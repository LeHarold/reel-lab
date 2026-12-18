"""Sync new episodes from Google Drive (drive.readonly) into reel-lab."""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from build import (
    extract_ew_title,
    find_ffmpeg,
    remux_mp4_and_poster,
    write_lesson_js,
)

REPO_DIR = Path(__file__).resolve().parent
DIST_DIR = REPO_DIR / "dist" / "client"
TOKEN_URL = "https://oauth2.googleapis.com/token"
DRIVE_API = "https://www.googleapis.com/drive/v3/files"
TIMEOUT_SEC = int(os.environ.get("DRIVE_TIMEOUT_SEC", "60"))
TZ_TW = dt.timezone(dt.timedelta(hours=8))


def extract_folder_id(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    m = re.search(r"/folders/([A-Za-z0-9_-]+)", val)
    return m.group(1) if m else val


def refresh_access_token(client_id: str, client_secret: str, refresh_token: str) -> str:
    body = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        }
    ).encode("utf-8")
    req = urllib.request.Request(TOKEN_URL, data=body, method="POST")
    with urllib.request.urlopen(req, timeout=TIMEOUT_SEC) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    tok = data.get("access_token", "")
    if not tok:
        raise RuntimeError("Drive OAuth refresh returned no access_token")
    return tok


def drive_json(url: str, token: str) -> dict:
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_SEC) as resp:
        return json.loads(resp.read().decode("utf-8"))


def drive_download(file_id: str, token: str) -> bytes:
    url = f"{DRIVE_API}/{urllib.parse.quote(file_id)}?alt=media&supportsAllDrives=true"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_SEC) as resp:
        return resp.read()


def list_folder_recursive(folder_id: str, token: str) -> list[dict]:
    items: list[dict] = []
    queue = [(folder_id, "")]
    seen_folders = {folder_id}
    while queue:
        cur_id, rel_prefix = queue.pop(0)
        page_token = ""
        while True:
            params = {
                "q": f"'{cur_id}' in parents and trashed = false",
                "fields": "nextPageToken,files(id,name,mimeType,createdTime,modifiedTime,size,parents)",
                "pageSize": "200",
                "supportsAllDrives": "true",
                "includeItemsFromAllDrives": "true",
            }
            if page_token:
                params["pageToken"] = page_token
            data = drive_json(f"{DRIVE_API}?{urllib.parse.urlencode(params)}", token)
            for f in data.get("files", []):
                rel = f"{rel_prefix}/{f['name']}".lstrip("/")
                if f.get("mimeType") == "application/vnd.google-apps.folder":
                    if f["id"] not in seen_folders:
                        seen_folders.add(f["id"])
                        queue.append((f["id"], rel))
                else:
                    items.append({**f, "rel_path": rel, "parent_id": cur_id})
            page_token = data.get("nextPageToken", "")
            if not page_token:
                break
    return sorted(items, key=lambda x: (x["rel_path"], x.get("createdTime", "")))


def parse_stamp(name: str, created_time: str) -> str:
    m = re.match(r"^(\d{4}-\d{2}-\d{2}--\d{2})(?:[_-]|$)", name)
    if m:
        return m.group(1)
    if created_time:
        ts = dt.datetime.fromisoformat(created_time.replace("Z", "+00:00")).astimezone(TZ_TW)
        return ts.strftime("%Y-%m-%d--%H")
    return dt.datetime.now(TZ_TW).strftime("%Y-%m-%d--%H")


def parse_title(series: str, stem: str, raw_html: str) -> str:
    if series == "EW":
        t = extract_ew_title(raw_html)
        if t:
            return t
    else:
        m = re.search(r"<title>(.*?)</title>", raw_html, re.S | re.I)
        if m:
            clean = re.sub(r"\s+", " ", m.group(1)).strip()
            clean = re.sub(r"^(?:K\d+\s*[｜|—–-]\s*)", "", clean, flags=re.I)
            if clean:
                return clean
    cleaned = re.sub(r"^\d{4}-\d{2}-\d{2}--\d{2}[_-]?", "", stem)
    return re.sub(r"_+", " ", cleaned).strip() or stem


def collect_candidates(files: list[dict]) -> list[dict]:
    candidates: list[dict] = []
    by_dir_stem: dict[tuple[str, str], dict[str, dict]] = {}
    for f in files:
        name = f["name"]
        low = name.lower()
        if low.endswith(".zip"):
            candidates.append({"kind": "zip", "key_id": f["id"], "name": name, "rel": f["rel_path"], "created": f.get("createdTime", ""), "file": f})
        elif low.endswith(".html") or low.endswith(".mp4"):
            stem = Path(name).stem
            ext = Path(name).suffix.lower()
            by_dir_stem.setdefault((f["parent_id"], stem), {})[ext] = f
    for (_, stem), pair in sorted(by_dir_stem.items(), key=lambda x: x[0]):
        if ".html" in pair and ".mp4" in pair:
            h_f, m_f = pair[".html"], pair[".mp4"]
            candidates.append({
                "kind": "pair",
                "key_id": f"{h_f['id']}+{m_f['id']}",
                "name": stem,
                "rel": h_f["rel_path"],
                "created": h_f.get("createdTime") or m_f.get("createdTime", ""),
                "html_file": h_f,
                "mp4_file": m_f,
            })
    return candidates


def read_candidate_payload(cand: dict, token: str) -> tuple[bytes, bytes, str] | None:
    if cand["kind"] == "zip":
        raw = drive_download(cand["file"]["id"], token)
        sha = hashlib.sha256(raw).hexdigest()
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            names = zf.namelist()
            hn = next((n for n in names if n.lower().endswith(".html")), None)
            mn = next((n for n in names if n.lower().endswith(".mp4")), None)
            if not hn or not mn:
                return None
            return zf.read(mn), zf.read(hn), sha
    mp4_bytes = drive_download(cand["mp4_file"]["id"], token)
    html_bytes = drive_download(cand["html_file"]["id"], token)
    sha = hashlib.sha256(mp4_bytes + b"\0" + html_bytes).hexdigest()
    return mp4_bytes, html_bytes, sha


def infer_k_category(title: str, raw_html: str) -> str:
    text = f"{title} {raw_html[:1500]}"
    if any(w in text for w in ("心理", "記憶", "認知", "偏差", "學習")):
        return "心理與學習"
    if any(w in text for w in ("賽局", "市場", "拍賣", "經濟", "成本", "折現")):
        return "經濟與決策"
    if any(w in text for w in ("演算法", "網路", "濾波", "取樣", "共識", "資訊熵", "PID")):
        return "工程與資訊"
    if any(w in text for w in ("機率", "統計", "馬可夫", "貝氏", "不等式")):
        return "數學與統計"
    return "自然科學"


def main() -> int:
    parser = argparse.ArgumentParser(description="從 Google Drive 匯入新集數至 reel-lab")
    parser.add_argument("--dry-run", action="store_true", help="僅檢查待匯入清單，不寫入檔案")
    args = parser.parse_args()

    cid = os.environ.get("GDRIVE_CLIENT_ID", "").strip()
    csec = os.environ.get("GDRIVE_CLIENT_SECRET", "").strip()
    rtok = os.environ.get("GDRIVE_REFRESH_TOKEN", "").strip()
    ew_folder = extract_folder_id(os.environ.get("GDRIVE_EW_FOLDER_ID", ""))
    k_folder = extract_folder_id(os.environ.get("GDRIVE_K_FOLDER_ID", ""))

    if not (cid and csec and rtok) or not (ew_folder or k_folder):
        print("Google Drive 憑證或資料夾 ID 尚未設定，略過 Drive 同步。")
        return 0

    token = refresh_access_token(cid, csec, rtok)
    ff_path = find_ffmpeg()

    imported_path = REPO_DIR / "drive-imported.json"
    imported = json.loads(imported_path.read_text("utf-8")) if imported_path.is_file() else {}
    ew_sources_path = REPO_DIR / "ew-sources.json"
    ew_sources = json.loads(ew_sources_path.read_text("utf-8"))
    approved_path = REPO_DIR / "approved.json"
    approved = json.loads(approved_path.read_text("utf-8"))
    stamps_path = REPO_DIR / "timestamps.json"
    times = json.loads(stamps_path.read_text("utf-8"))
    catalog_path = DIST_DIR / "catalog.js"
    rows = json.loads(catalog_path.read_text("utf-8").split("=", 1)[1])

    k_rows = [r for r in rows if r[0].startswith("K")]
    ew_rows = [r for r in rows if r[0].startswith("EW")]
    k_times = times[: len(k_rows)]
    ew_times = times[len(k_rows) :]

    known_ids = {v.get("file_id") for v in imported.values()}
    known_hashes = (
        {v.get("sha256") for v in imported.values()}
        | {v.get("sha256") for v in ew_sources.values() if v.get("sha256")}
        | {v[1] for v in approved.values() if v[1]}
    )

    next_num = {
        "EW": max((int(r[0][2:]) for r in ew_rows), default=0) + 1,
        "K": max((int(r[0][1:]) for r in k_rows), default=0) + 1,
    }

    added: list[str] = []
    for series, folder_id in (("EW", ew_folder), ("K", k_folder)):
        if not folder_id:
            continue
        files = list_folder_recursive(folder_id, token)
        for cand in collect_candidates(files):
            if cand["key_id"] in known_ids:
                continue
            payload = read_candidate_payload(cand, token)
            if payload is None:
                continue
            mp4_bytes, html_bytes, sha = payload
            if sha in known_hashes:
                continue
            ep_id = f"{series}{next_num[series]:03d}"
            raw_html = html_bytes.decode("utf-8", errors="replace")
            stem = Path(cand["name"]).stem
            stamp = parse_stamp(stem, cand["created"])
            title = parse_title(series, stem, raw_html)
            cat = "電磁與科技" if series == "EW" else infer_k_category(title, raw_html)

            if args.dry_run:
                print(f"[DRY-RUN] {ep_id} <- {cand['rel']} | {stamp} | {title}")
                next_num[series] += 1
                known_hashes.add(sha)
                continue

            remux_mp4_and_poster(mp4_bytes, DIST_DIR / f"{ep_id}.mp4", DIST_DIR / f"{ep_id}.jpg", ff_path, overwrite_poster=True)
            write_lesson_js(raw_html, DIST_DIR / f"{ep_id}.js", optimize_img=True, max_w=1600, ff_path=ff_path)

            row = [ep_id, title, cat, "", stamp]
            if series == "EW":
                ew_rows.append(row)
                ew_times.append(stamp)
                ew_sources[ep_id] = {"title": title, "stamp": stamp, "zip": cand["rel"], "sha256": sha, "version": "original"}
            else:
                k_rows.append(row)
                k_times.append(stamp)
                approved[ep_id] = [title, sha]

            imported[ep_id] = {"file_id": cand["key_id"], "sha256": sha, "name": cand["rel"], "stamp": stamp}
            known_ids.add(cand["key_id"])
            known_hashes.add(sha)
            next_num[series] += 1
            added.append(ep_id)
            print(f"已匯入 {ep_id}: {title} ({cand['rel']})")

    if args.dry_run or not added:
        if not added and not args.dry_run:
            print("Google Drive 無新集數。")
        return 0

    ew_sources_path.write_text(json.dumps(ew_sources, ensure_ascii=False, indent=1), "utf-8")
    approved_path.write_text(json.dumps(approved, ensure_ascii=False, indent=1), "utf-8")
    imported_path.write_text(json.dumps(imported, ensure_ascii=False, indent=2) + "\n", "utf-8")
    stamps_path.write_text(json.dumps(k_times + ew_times), "utf-8")
    catalog_path.write_text("const catalog=" + json.dumps(k_rows + ew_rows, ensure_ascii=False), "utf-8")
    print(f"Drive 同步完成：新增 {len(added)} 集 ({', '.join(added)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
