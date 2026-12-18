"""Sync episodes from Google Drive (drive.readonly) with dynamic multi-series auto-discovery."""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import io
import json
import os
import re
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from build import extract_ew_title, find_ffmpeg, remux_mp4_and_poster, write_lesson_js

REPO_DIR = Path(__file__).resolve().parent
DIST_DIR = REPO_DIR / "dist" / "client"
TOKEN_URL = "https://oauth2.googleapis.com/token"
DRIVE_API = "https://www.googleapis.com/drive/v3/files"
TIMEOUT_SEC = int(os.environ.get("DRIVE_TIMEOUT_SEC", "60"))
TZ_TW = dt.timezone(dt.timedelta(hours=8))
PALETTE = [("#1e5f74", "#e5f2f6"), ("#6b3fa0", "#efe8f8"), ("#2b6e44", "#e6f4eb"), ("#9a4a1e", "#faeee5"), ("#4c5b75", "#eaedf3")]


def extract_folder_id(raw: str) -> str:
    val = (raw or "").strip()
    m = re.search(r"/folders/([A-Za-z0-9_-]+)", val)
    return m.group(1) if m else val


def refresh_access_token(cid: str, csec: str, rtok: str) -> str:
    body = urllib.parse.urlencode({"client_id": cid, "client_secret": csec, "refresh_token": rtok, "grant_type": "refresh_token"}).encode("utf-8")
    with urllib.request.urlopen(urllib.request.Request(TOKEN_URL, data=body, method="POST"), timeout=TIMEOUT_SEC) as resp:
        tok = json.loads(resp.read().decode("utf-8")).get("access_token", "")
    if not tok:
        raise RuntimeError("Drive OAuth refresh returned no access_token")
    return tok


def drive_json(url: str, token: str) -> dict:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=TIMEOUT_SEC) as resp:
        return json.loads(resp.read().decode("utf-8"))


def drive_download(file_id: str, token: str) -> bytes:
    url = f"{DRIVE_API}/{urllib.parse.quote(file_id)}?alt=media&supportsAllDrives=true"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=TIMEOUT_SEC) as resp:
        return resp.read()


def list_children(folder_id: str, token: str, folders_only: bool = False) -> list[dict]:
    items: list[dict] = []
    page_token = ""
    extra = " and mimeType = 'application/vnd.google-apps.folder'" if folders_only else ""
    while True:
        params = {
            "q": f"'{folder_id}' in parents and trashed = false{extra}",
            "fields": "nextPageToken,files(id,name,mimeType,createdTime,modifiedTime,size,parents)",
            "pageSize": "200",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
        }
        if page_token:
            params["pageToken"] = page_token
        data = drive_json(f"{DRIVE_API}?{urllib.parse.urlencode(params)}", token)
        items.extend(data.get("files", []))
        page_token = data.get("nextPageToken", "")
        if not page_token:
            break
    return sorted(items, key=lambda x: (x["name"], x.get("createdTime", "")))


def list_folder_recursive(folder_id: str, token: str) -> list[dict]:
    items: list[dict] = []
    queue = [(folder_id, "")]
    seen = {folder_id}
    while queue:
        cur_id, prefix = queue.pop(0)
        for f in list_children(cur_id, token):
            rel = f"{prefix}/{f['name']}".lstrip("/")
            if f.get("mimeType") == "application/vnd.google-apps.folder":
                if f["id"] not in seen:
                    seen.add(f["id"])
                    queue.append((f["id"], rel))
            else:
                items.append({**f, "rel_path": rel, "parent_id": cur_id})
    return sorted(items, key=lambda x: (x["rel_path"], x.get("createdTime", "")))


def next_series_code(existing: set[str]) -> str:
    for c1 in "TUVWXYZABCDEFGHIJKLMNOPQRS":
        for c2 in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
            code = c1 + c2
            if code not in existing:
                return code
    raise RuntimeError("No available series codes")


def discover_series_folders(cfg_list: list[dict], token: str) -> tuple[list[tuple[dict, str]], bool]:
    changed = False
    by_code = {s["code"]: s for s in cfg_list}
    targets: list[tuple[dict, str]] = []
    seen_folders: set[str] = set()

    root_id = extract_folder_id(os.environ.get("GDRIVE_ROOT_FOLDER_ID", ""))
    ignore = {x.strip() for x in os.environ.get("GDRIVE_IGNORE_FOLDERS", "").split(",") if x.strip()}
    if root_id:
        for sub in list_children(root_id, token, folders_only=True):
            fname, fid = sub["name"].strip(), sub["id"]
            if fname in ignore or fid in ignore:
                continue
            matched = next((s for s in cfg_list if s.get("drive_folder_id") == fid or fname in s.get("drive_folders", [])), None)
            if not matched:
                code = next_series_code(set(by_code))
                color, bg = PALETTE[(len(cfg_list) - 2) % len(PALETTE)]
                matched = {"code": code, "name": fname[:14], "drive_folders": [fname], "drive_folder_id": fid, "color": color, "bg": bg, "portrait": True, "has_categories": False}
                cfg_list.append(matched)
                by_code[code] = matched
                changed = True
            elif matched.get("drive_folder_id") != fid:
                matched["drive_folder_id"] = fid
                changed = True
            if fid not in seen_folders:
                targets.append((matched, fid))
                seen_folders.add(fid)

    for code, env_key in (("EW", "GDRIVE_EW_FOLDER_ID"), ("K", "GDRIVE_K_FOLDER_ID")):
        fid = extract_folder_id(os.environ.get(env_key, ""))
        if fid and fid not in seen_folders and code in by_code:
            targets.append((by_code[code], fid))
            seen_folders.add(fid)
    return targets, changed


def norm_key(stem: str) -> str:
    s = re.sub(r"^(?:\d{8}_\d{2}_|\d{4}-\d{2}-\d{2}--\d{2}[_-])", "", stem)
    return re.sub(r"(?:_(?:15s|30s|60s|9x16|16x9|v\d+))+$", "", s, flags=re.I).lower()


def collect_candidates(files: list[dict], root_folder_id: str) -> list[dict]:
    cands: list[dict] = []
    by_dir_stem: dict[tuple[str, str], dict[str, dict]] = {}
    by_subdir: dict[str, list[dict]] = {}

    def put_file(f: dict) -> None:
        p = Path(f["name"])
        slot = by_dir_stem.setdefault((f["parent_id"], norm_key(p.stem)), {})
        ext = p.suffix.lower()
        prev = slot.get(ext)
        if not prev or (f.get("modifiedTime", ""), f["name"]) > (prev.get("modifiedTime", ""), prev["name"]):
            slot[ext] = f

    for f in files:
        low = f["name"].lower()
        if low.endswith(".zip"):
            cands.append({"kind": "zip", "key_id": f["id"], "name": f["name"], "rel": f["rel_path"], "created": f.get("createdTime", ""), "file": f})
        elif low.endswith((".html", ".mp4")):
            if f["parent_id"] != root_folder_id:
                by_subdir.setdefault(f["parent_id"], []).append(f)
            else:
                put_file(f)

    for sub_id, sub_files in sorted(by_subdir.items()):
        htmls = [f for f in sub_files if f["name"].lower().endswith(".html")]
        mp4s = [f for f in sub_files if f["name"].lower().endswith(".mp4")]
        if len(htmls) == 1 and len(mp4s) == 1:
            stem = Path(htmls[0]["rel_path"]).parent.name
            cands.append({"kind": "pair", "key_id": f"{htmls[0]['id']}+{mp4s[0]['id']}", "name": stem, "rel": htmls[0]["rel_path"], "created": htmls[0].get("createdTime") or mp4s[0].get("createdTime", ""), "html_file": htmls[0], "mp4_file": mp4s[0]})
        else:
            for f in sub_files:
                put_file(f)

    for _, pair in sorted(by_dir_stem.items()):
        h_f, m_f = pair.get(".html"), pair.get(".mp4")
        stem = Path((h_f or m_f)["name"]).stem
        if h_f and m_f:
            cands.append({"kind": "pair", "key_id": f"{h_f['id']}+{m_f['id']}", "name": stem, "rel": h_f["rel_path"], "created": h_f.get("createdTime") or m_f.get("createdTime", ""), "html_file": h_f, "mp4_file": m_f})
        elif m_f:
            cands.append({"kind": "video", "key_id": m_f["id"], "name": stem, "rel": m_f["rel_path"], "created": m_f.get("createdTime", ""), "mp4_file": m_f})
        elif h_f:
            cands.append({"kind": "page", "key_id": h_f["id"], "name": stem, "rel": h_f["rel_path"], "created": h_f.get("createdTime", ""), "html_file": h_f})
    return cands


def read_payload(cand: dict, token: str) -> tuple[str, bytes | None, bytes | None, str] | None:
    if cand["kind"] == "zip":
        raw = drive_download(cand["file"]["id"], token)
        sha = hashlib.sha256(raw).hexdigest()
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            hn = next((n for n in zf.namelist() if n.lower().endswith(".html")), None)
            mn = next((n for n in zf.namelist() if n.lower().endswith(".mp4")), None)
            if not hn and not mn:
                return None
            mode = "full" if (hn and mn) else ("video" if mn else "page")
            return mode, (zf.read(mn) if mn else None), (zf.read(hn) if hn else None), sha
    mp4_b = drive_download(cand["mp4_file"]["id"], token) if "mp4_file" in cand else None
    html_b = drive_download(cand["html_file"]["id"], token) if "html_file" in cand else None
    sha = hashlib.sha256((mp4_b or b"") + b"\0" + (html_b or b"")).hexdigest()
    mode = "full" if (mp4_b and html_b) else ("video" if mp4_b else "page")
    return mode, mp4_b, html_b, sha


def parse_stamp(name: str, created_time: str) -> str:
    m = re.match(r"^(\d{4}-\d{2}-\d{2}--\d{2})(?:[_-]|$)", name)
    if m:
        return m.group(1)
    m2 = re.match(r"^(\d{4})(\d{2})(\d{2})_(\d{2})(?:[_-]|$)", name)
    if m2:
        return f"{m2.group(1)}-{m2.group(2)}-{m2.group(3)}--{m2.group(4)}"
    if created_time:
        return dt.datetime.fromisoformat(created_time.replace("Z", "+00:00")).astimezone(TZ_TW).strftime("%Y-%m-%d--%H")
    return dt.datetime.now(TZ_TW).strftime("%Y-%m-%d--%H")


def parse_title(series: str, stem: str, raw_html: str) -> str:
    if series == "EW" and raw_html:
        t = extract_ew_title(raw_html)
        if t:
            return t
    if raw_html:
        m = re.search(r"<title>(.*?)</title>", raw_html, re.S | re.I)
        if m:
            raw_t = html.unescape(m.group(1))
            clean = re.sub(r"^(?:[A-Z]+\d+\s*[｜|—–-]\s*)", "", re.sub(r"\s+", " ", raw_t).strip(), flags=re.I)
            if clean:
                return clean
    cleaned = re.sub(r"^(?:\d{8}_\d{2}_|\d{4}-\d{2}-\d{2}--\d{2}[_-]?)", "", stem)
    return re.sub(r"_+", " ", cleaned).strip() or stem


def infer_k_category(title: str, raw_html: str) -> str:
    text = f"{title} {raw_html[:1500]}"
    for cat, words in (("心理與學習", ("心理", "記憶", "認知", "偏差", "學習")), ("經濟與決策", ("賽局", "市場", "拍賣", "經濟", "成本", "折現")), ("工程與資訊", ("演算法", "網路", "濾波", "取樣", "共識", "資訊熵", "PID")), ("數學與統計", ("機率", "統計", "馬可夫", "貝氏", "不等式"))):
        if any(w in text for w in words):
            return cat
    return "自然科學"


def write_series_js(cfg_list: list[dict]) -> None:
    pub = [{k: s[k] for k in ("code", "name", "color", "bg", "portrait", "has_categories")} for s in cfg_list]
    (DIST_DIR / "series.js").write_text("const seriesList=" + json.dumps(pub, ensure_ascii=False), "utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="從 Google Drive 自動探索主題資料夾並匯入新集數")
    parser.add_argument("--dry-run", action="store_true", help="僅預覽偵測到的資料夾與待匯入集數")
    args = parser.parse_args()

    cid, csec, rtok = (os.environ.get(k, "").strip() for k in ("GDRIVE_CLIENT_ID", "GDRIVE_CLIENT_SECRET", "GDRIVE_REFRESH_TOKEN"))
    has_folder = any(os.environ.get(k, "").strip() for k in ("GDRIVE_ROOT_FOLDER_ID", "GDRIVE_EW_FOLDER_ID", "GDRIVE_K_FOLDER_ID"))
    if not (cid and csec and rtok) or not has_folder:
        print("Google Drive 憑證或資料夾 ID 尚未設定，略過 Drive 同步。")
        return 0

    token = refresh_access_token(cid, csec, rtok)
    ff_path = find_ffmpeg()
    cfg_path = REPO_DIR / "series-config.json"
    cfg_list = json.loads(cfg_path.read_text("utf-8"))
    targets, cfg_changed = discover_series_folders(cfg_list, token)

    imported_path = REPO_DIR / "drive-imported.json"
    imported = json.loads(imported_path.read_text("utf-8")) if imported_path.is_file() else {}
    ew_sources_path, approved_path = REPO_DIR / "ew-sources.json", REPO_DIR / "approved.json"
    ew_sources = json.loads(ew_sources_path.read_text("utf-8"))
    approved = json.loads(approved_path.read_text("utf-8"))
    rows = json.loads((DIST_DIR / "catalog.js").read_text("utf-8").split("=", 1)[1])

    known_ids = {v.get("file_id") for v in imported.values()}
    known_hashes = {v.get("sha256") for v in imported.values()} | {v.get("sha256") for v in ew_sources.values() if v.get("sha256")} | {v[1] for v in approved.values() if v[1]}
    next_num: dict[str, int] = {}
    for r in rows:
        m = re.match(r"^([A-Z]+)(\d+)$", r[0])
        if m:
            next_num[m.group(1)] = max(next_num.get(m.group(1), 0), int(m.group(2)))

    added: list[str] = []
    for s_cfg, fid in targets:
        code = s_cfg["code"]
        for cand in collect_candidates(list_folder_recursive(fid, token), fid):
            if cand["key_id"] in known_ids:
                continue
            payload = read_payload(cand, token)
            if not payload or payload[3] in known_hashes:
                continue
            mode, mp4_b, html_b, sha = payload
            n = next_num.get(code, 0) + 1
            ep_id = f"{code}{n:03d}"
            raw_html = html_b.decode("utf-8", errors="replace") if html_b else ""
            stem = Path(cand["name"]).stem
            stamp = parse_stamp(stem, cand["created"])
            title = parse_title(code, stem, raw_html)
            cat = infer_k_category(title, raw_html) if code == "K" else s_cfg["name"]

            if args.dry_run:
                print(f"[DRY-RUN] {ep_id} ({mode}) <- {cand['rel']} | {stamp} | {title}")
            else:
                if mp4_b:
                    remux_mp4_and_poster(mp4_b, DIST_DIR / f"{ep_id}.mp4", DIST_DIR / f"{ep_id}.jpg", ff_path, overwrite_poster=True)
                if html_b:
                    write_lesson_js(raw_html, DIST_DIR / f"{ep_id}.js", optimize_img=True, max_w=1600, ff_path=ff_path)
                row = [ep_id, title, cat, "", stamp] + ([mode] if mode in ("video", "page") else [])
                if code == "K":
                    insert_at = next((i for i, r in enumerate(rows) if not r[0].startswith("K")), len(rows))
                    rows.insert(insert_at, row)
                    approved[ep_id] = [title, sha]
                else:
                    rows.append(row)
                    if code == "EW":
                        ew_sources[ep_id] = {"title": title, "stamp": stamp, "zip": cand["rel"], "sha256": sha, "version": "original"}
                imported[ep_id] = {"file_id": cand["key_id"], "sha256": sha, "name": cand["rel"], "stamp": stamp, "mode": mode}
                added.append(ep_id)
                print(f"已匯入 {ep_id} ({mode}): {title}")

            next_num[code] = n
            known_ids.add(cand["key_id"])
            known_hashes.add(sha)

    if args.dry_run:
        return 0
    if cfg_changed:
        cfg_path.write_text(json.dumps(cfg_list, ensure_ascii=False, indent=2) + "\n", "utf-8")
        write_series_js(cfg_list)
    if not added:
        print("Google Drive 無新集數。")
        return 0

    ew_sources_path.write_text(json.dumps(ew_sources, ensure_ascii=False, indent=1), "utf-8")
    approved_path.write_text(json.dumps(approved, ensure_ascii=False, indent=1), "utf-8")
    imported_path.write_text(json.dumps(imported, ensure_ascii=False, indent=2) + "\n", "utf-8")
    (REPO_DIR / "timestamps.json").write_text(json.dumps([r[4] for r in rows]), "utf-8")
    (DIST_DIR / "catalog.js").write_text("const catalog=" + json.dumps(rows, ensure_ascii=False), "utf-8")
    print(f"Drive 同步完成：新增 {len(added)} 集 ({', '.join(added)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
