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


_MEDIA_TAIL_RE = re.compile(r"(?:[_\-\s.](?:15s|30s|60s|9x16|16x9))+$", re.I)
_VER_TAIL_RE = re.compile(r"(?:[_\-\s.]|(?<=[^\x00-\x7f]))v(\d+)$", re.I)


def strip_media_ver_tail(stem: str) -> str:
    s = stem
    while True:
        s2 = _MEDIA_TAIL_RE.sub("", s)
        if s2 != s:
            s = s2
            continue
        m = _VER_TAIL_RE.search(s)
        if m:
            s = s[: m.start()]
            continue
        break
    return s


def parse_version(name: str) -> int:
    s = Path(name).stem
    ver = 1
    while True:
        s2 = _MEDIA_TAIL_RE.sub("", s)
        if s2 != s:
            s = s2
            continue
        m = _VER_TAIL_RE.search(s)
        if m:
            ver = max(ver, int(m.group(1)))
            s = s[: m.start()]
            continue
        break
    return ver


def norm_key(stem: str) -> str:
    s = re.sub(r"^(?:\d{8}_\d{2}_|\d{4}-\d{2}-\d{2}--\d{2}[_-])", "", stem)
    return strip_media_ver_tail(s).lower()


def collect_candidates(files: list[dict], root_folder_id: str) -> list[dict]:
    cands: list[dict] = []
    by_dir_stem: dict[tuple[str, str], dict[str, dict]] = {}
    by_subdir: dict[str, list[dict]] = {}

    def put_file(f: dict) -> None:
        p = Path(f["name"])
        slot = by_dir_stem.setdefault((f["parent_id"], norm_key(p.stem)), {})
        ext = p.suffix.lower()
        prev = slot.get(ext)
        rank = (parse_version(f["name"]), f.get("modifiedTime", ""), f["name"])
        prev_rank = (parse_version(prev["name"]), prev.get("modifiedTime", ""), prev["name"]) if prev else None
        if not prev or rank > prev_rank:
            slot[ext] = f

    for f in files:
        low = f["name"].lower()
        if low.endswith(".zip"):
            v = parse_version(f["name"])
            cands.append({"kind": "zip", "key_id": f["id"], "name": f["name"], "rel": f["rel_path"], "created": f.get("createdTime", ""), "file": f, "ver": v, "html_ver": v, "mp4_ver": v, "norm": norm_key(Path(f["name"]).stem)})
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
            hv, mv = parse_version(htmls[0]["name"]), parse_version(mp4s[0]["name"])
            ver = max(hv, mv, parse_version(stem), 1)
            norm = norm_key(Path(htmls[0]["name"]).stem)
            cands.append({"kind": "pair", "key_id": f"{htmls[0]['id']}+{mp4s[0]['id']}", "name": stem, "rel": htmls[0]["rel_path"], "created": htmls[0].get("createdTime") or mp4s[0].get("createdTime", ""), "html_file": htmls[0], "mp4_file": mp4s[0], "ver": ver, "html_ver": hv, "mp4_ver": mv, "norm": norm})
        else:
            for f in sub_files:
                put_file(f)

    for _, pair in sorted(by_dir_stem.items()):
        h_f, m_f = pair.get(".html"), pair.get(".mp4")
        stem = Path((h_f or m_f)["name"]).stem
        hv = parse_version(h_f["name"]) if h_f else 0
        mv = parse_version(m_f["name"]) if m_f else 0
        ver = max(hv, mv, 1)
        norm = norm_key(stem)
        if h_f and m_f:
            cands.append({"kind": "pair", "key_id": f"{h_f['id']}+{m_f['id']}", "name": stem, "rel": h_f["rel_path"], "created": h_f.get("createdTime") or m_f.get("createdTime", ""), "html_file": h_f, "mp4_file": m_f, "ver": ver, "html_ver": hv, "mp4_ver": mv, "norm": norm})
        elif m_f:
            cands.append({"kind": "video", "key_id": m_f["id"], "name": stem, "rel": m_f["rel_path"], "created": m_f.get("createdTime", ""), "mp4_file": m_f, "ver": ver, "html_ver": 0, "mp4_ver": mv, "norm": norm})
        elif h_f:
            cands.append({"kind": "page", "key_id": h_f["id"], "name": stem, "rel": h_f["rel_path"], "created": h_f.get("createdTime", ""), "html_file": h_f, "ver": ver, "html_ver": hv, "mp4_ver": 0, "norm": norm})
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


def extract_ep_tag(name: str) -> str:
    m = re.search(r"(?:^|[_\W])EP\.?(\d+)(?:[_\W]|$)", name, re.I)
    return f"EP{int(m.group(1)):02d}" if m else ""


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
            clean = re.sub(r"\s*(?:[—–-]\s*(?:中國載具每小時科普|全球電戰載具每小時科普)|[|｜]\s*(?:全球電戰載具每小時科普|Codex\s*互動圖解筆記)|互動式科普學習頁)\s*$", "", clean).strip()
            if clean:
                return clean
    cleaned = re.sub(r"^(?:\d{8}(?:_\d{2})?_|\d{4}-\d{2}-\d{2}--\d{2}[_-]?)", "", stem)
    cleaned = strip_media_ver_tail(cleaned)
    return re.sub(r"_+", " ", cleaned).strip() or stem


K_CAT_RULES = (
    ("心理與學習", ("心理", "記憶", "認知", "偏差", "學習")),
    ("經濟與決策", ("賽局", "市場", "拍賣", "經濟", "成本", "折現", "傑文斯", "路徑依賴", "鎖定", "帕雷托", "權衡", "阿羅", "投票", "訂單簿", "滑價", "謝林", "隔離")),
    ("工程與資訊", ("演算法", "網路", "濾波", "取樣", "採樣", "混疊", "共識", "資訊熵", "PID", "漢明", "錯誤更正", "密鑰", "密碼學", "拜占庭", "布魯克斯", "康威", "阻抗", "過擬合", "偏誤—變異數")),
    ("數學與統計", ("機率", "統計", "馬可夫", "貝氏", "不等式", "混沌", "蝴蝶效應", "倉本", "自發同步", "林迪", "失效率", "本福特", "檢驗悖論")),
)


def infer_category(code: str, title: str, raw_html: str, default_name: str) -> str:
    text = f"{title} {raw_html[:1500]}"
    if code == "K":
        for cat, words in K_CAT_RULES:
            if any(w in title for w in words):
                return cat
        for cat, words in K_CAT_RULES:
            if any(w in text for w in words):
                return cat
        return "自然科學"
    if code == "HDA":
        for key, cat in (("行・", "行・交通"), ("住・", "住・宿舍"), ("食・", "食・飲食"), ("衣・", "衣・穿搭")):
            if key in title:
                return cat
        return "留學生活"
    if code == "CN":
        for pat, cat in (("潛艦|驅逐艦|航母|航空母艦|兩棲攻擊艦", "海軍艦艇"), ("坦克|戰車|加榴砲|裝甲", "陸戰裝甲"), ("飛彈|巡弋", "飛彈打擊"), ("無人機|無人作戰|無人偵察", "無人機"), ("火箭|衛星|北斗|動車|客機|水陸兩棲", "航太與民用")):
            if re.search(pat, title):
                return cat
        return "戰機與航空"
    if code == "GEW":
        for pat, cat in (("驅逐艦|偵察船|偵察艦|海軍", "艦載電戰"), ("無人|誘餌|MALD|Harop", "無人機與誘餌"), ("陸基|陸軍|太空|反衛星|被動式電子偵察", "陸基與太空"), ("大型|預警|RC-135|RC-2|EC-130|運-9|Il-22|G550|GlobalEye|E-2D|EC-1", "大型電偵預警")):
            if re.search(pat, title, re.I):
                return cat
        return "戰術電戰機"
    return default_name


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
    yt_path = DIST_DIR / "yt-map.js"
    yt_ids = set(json.loads(yt_path.read_text("utf-8").split("=", 1)[1])) if yt_path.is_file() else set()
    row_idx = {r[0]: i for i, r in enumerate(rows)}

    skipped = imported.get("_skipped", [])
    imp_entries = [v for k, v in imported.items() if k != "_skipped" and isinstance(v, dict)]
    known_ids = {v.get("file_id") for v in imp_entries + skipped if v.get("file_id")}
    existing_by_tag: dict[tuple[str, str], str] = {}
    existing_by_norm: dict[tuple[str, str], str] = {}
    for ep_k, v in imported.items():
        if ep_k == "_skipped" or not isinstance(v, dict) or ep_k not in row_idx:
            continue
        mk = re.match(r"^([A-Z]+)", ep_k)
        if not mk:
            continue
        ep_code = mk.group(1)
        ep_name = v.get("name", "")
        tag = extract_ep_tag(ep_name)
        if tag:
            existing_by_tag[(ep_code, tag)] = ep_k
        nk = norm_key(Path(ep_name).stem)
        if nk:
            existing_by_norm[(ep_code, nk)] = ep_k
    for ep_k, v in ew_sources.items():
        if ep_k not in row_idx or not isinstance(v, dict):
            continue
        nk = norm_key(Path(str(v.get("zip", ""))).stem)
        if nk:
            existing_by_norm.setdefault(("EW", nk), ep_k)
    known_hashes = (
        {v.get("sha256") for v in imp_entries + skipped if v.get("sha256")}
        | {v.get("sha256") for v in ew_sources.values() if v.get("sha256")}
        | {v[1] for v in approved.values() if v[1]}
    )
    next_num: dict[str, int] = {}
    for r in rows:
        m = re.match(r"^([A-Z]+)(\d+)$", r[0])
        if m:
            next_num[m.group(1)] = max(next_num.get(m.group(1), 0), int(m.group(2)))

    added: list[str] = []
    updated: list[str] = []
    for s_cfg, fid in targets:
        code = s_cfg["code"]
        raw_cands = collect_candidates(list_folder_recursive(fid, token), fid)
        best_by_key: dict[tuple[str, str], dict] = {}
        for cand in raw_cands:
            tag = extract_ep_tag(cand["name"])
            logical_key = ("tag", tag) if tag else ("norm", cand["norm"])
            prev_c = best_by_key.get(logical_key)
            c_rank = (cand["ver"], cand["html_ver"] + cand["mp4_ver"], cand["created"], cand["name"])
            p_rank = (prev_c["ver"], prev_c["html_ver"] + prev_c["mp4_ver"], prev_c["created"], prev_c["name"]) if prev_c else None
            if not prev_c or c_rank > p_rank:
                best_by_key[logical_key] = cand
        cands = sorted(best_by_key.values(), key=lambda x: (extract_ep_tag(x["name"]) or x["norm"], x["name"]))
        for cand in cands:
            if cand["key_id"] in known_ids:
                continue
            tag = extract_ep_tag(cand["name"])
            target_ep = (existing_by_tag.get((code, tag)) if tag else None) or existing_by_norm.get((code, cand["norm"]))
            if target_ep:
                prev_imp = imported.get(target_ep, {})
                prev_ver = int(prev_imp.get("ver") or parse_version(prev_imp.get("name", "")))
                prev_mode = prev_imp.get("mode", "full")
                prev_hv = int(prev_imp.get("html_ver", 1 if prev_mode in ("full", "page") else 0))
                prev_mv = int(prev_imp.get("mp4_ver", 1 if prev_mode in ("full", "video") else 0))
                can_upgrade = (
                    cand["ver"] >= 2
                    and cand["ver"] >= prev_ver
                    and (cand["html_ver"] == 0 or cand["html_ver"] >= prev_hv)
                    and (cand["mp4_ver"] == 0 or cand["mp4_ver"] >= prev_mv)
                )
                if not can_upgrade:
                    continue
                payload = read_payload(cand, token)
                if not payload or payload[3] in known_hashes:
                    continue
                mode, mp4_b, html_b, sha = payload
                raw_html = html_b.decode("utf-8", errors="replace") if html_b else ""
                stem = Path(cand["name"]).stem
                old_row = rows[row_idx[target_ep]]
                old_title, old_cat, old_sub, old_stamp = old_row[1], old_row[2], old_row[3], old_row[4]
                new_title = parse_title(code, stem, raw_html) if (html_b or not old_title) else old_title
                new_cat = infer_category(code, new_title, raw_html, s_cfg["name"]) if (html_b or not old_cat) else old_cat
                if args.dry_run:
                    print(f"[DRY-RUN][UPGRADE v{cand['ver']}] {target_ep} ({mode}) <- {cand['rel']} | {new_title}")
                else:
                    if mp4_b:
                        remux_mp4_and_poster(mp4_b, DIST_DIR / f"{target_ep}.mp4", DIST_DIR / f"{target_ep}.jpg", ff_path, overwrite_poster=True)
                    if html_b:
                        write_lesson_js(raw_html, DIST_DIR / f"{target_ep}.js", optimize_img=True, max_w=1100, ff_path=ff_path)
                    has_js = (DIST_DIR / f"{target_ep}.js").is_file()
                    has_vid = (DIST_DIR / f"{target_ep}.mp4").is_file() or (target_ep in yt_ids)
                    final_mode = "full" if (has_js and has_vid) else ("video" if has_vid else "page")
                    rows[row_idx[target_ep]] = [target_ep, new_title, new_cat, old_sub, old_stamp] + ([final_mode] if final_mode in ("video", "page") else [])
                    if code == "K":
                        approved[target_ep] = [new_title, sha]
                    elif code == "EW":
                        ew_sources[target_ep] = {"title": new_title, "stamp": old_stamp, "zip": cand["rel"], "sha256": sha, "version": f"v{cand['ver']}"}
                    imported[target_ep] = {"file_id": cand["key_id"], "sha256": sha, "name": cand["rel"], "stamp": old_stamp, "mode": final_mode, "ver": cand["ver"], "html_ver": cand["html_ver"], "mp4_ver": cand["mp4_ver"]}
                    updated.append(target_ep)
                    print(f"已更新 {target_ep} (v{cand['ver']}, {final_mode}): {new_title}")
                known_ids.add(cand["key_id"])
                known_hashes.add(sha)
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
            cat = infer_category(code, title, raw_html, s_cfg["name"])

            if args.dry_run:
                print(f"[DRY-RUN] {ep_id} ({mode}) <- {cand['rel']} | {stamp} | {title}")
            else:
                if mp4_b:
                    remux_mp4_and_poster(mp4_b, DIST_DIR / f"{ep_id}.mp4", DIST_DIR / f"{ep_id}.jpg", ff_path, overwrite_poster=True)
                if html_b:
                    write_lesson_js(raw_html, DIST_DIR / f"{ep_id}.js", optimize_img=True, max_w=1100, ff_path=ff_path)
                row = [ep_id, title, cat, "", stamp] + ([mode] if mode in ("video", "page") else [])
                if code == "K":
                    insert_at = next((i for i, r in enumerate(rows) if not r[0].startswith("K")), len(rows))
                    rows.insert(insert_at, row)
                    row_idx = {r[0]: i for i, r in enumerate(rows)}
                    approved[ep_id] = [title, sha]
                else:
                    row_idx[ep_id] = len(rows)
                    rows.append(row)
                    if code == "EW":
                        ew_sources[ep_id] = {"title": title, "stamp": stamp, "zip": cand["rel"], "sha256": sha, "version": f"v{cand['ver']}" if cand["ver"] >= 2 else "original"}
                imported[ep_id] = {"file_id": cand["key_id"], "sha256": sha, "name": cand["rel"], "stamp": stamp, "mode": mode, "ver": cand["ver"], "html_ver": cand["html_ver"], "mp4_ver": cand["mp4_ver"]}
                added.append(ep_id)
                print(f"已匯入 {ep_id} ({mode}): {title}")

            next_num[code] = n
            known_ids.add(cand["key_id"])
            known_hashes.add(sha)
            if tag:
                existing_by_tag[(code, tag)] = ep_id
            if cand["norm"]:
                existing_by_norm[(code, cand["norm"])] = ep_id

    if args.dry_run:
        return 0
    if cfg_changed:
        cfg_path.write_text(json.dumps(cfg_list, ensure_ascii=False, indent=2) + "\n", "utf-8")
        write_series_js(cfg_list)
    if not added and not updated:
        print("Google Drive 無新集數或 v2 更新。")
        return 0

    ew_sources_path.write_text(json.dumps(ew_sources, ensure_ascii=False, indent=1), "utf-8")
    approved_path.write_text(json.dumps(approved, ensure_ascii=False, indent=1), "utf-8")
    imported_path.write_text(json.dumps(imported, ensure_ascii=False, indent=2) + "\n", "utf-8")
    (REPO_DIR / "timestamps.json").write_text(json.dumps([r[4] for r in rows]), "utf-8")
    (DIST_DIR / "catalog.js").write_text("const catalog=" + json.dumps(rows, ensure_ascii=False), "utf-8")
    parts = []
    if added:
        parts.append(f"新增 {len(added)} 集 ({', '.join(added)})")
    if updated:
        parts.append(f"更新 {len(updated)} 集 ({', '.join(updated)})")
    print("Drive 同步完成：" + "；".join(parts))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
