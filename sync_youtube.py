"""Sync YouTube channel videos (and optionally upload new MP4s) across all series into dist/client/yt-map.js."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent
DIST_DIR = REPO_DIR / "dist" / "client"
TOKEN_URL = "https://oauth2.googleapis.com/token"
YT_API = "https://www.googleapis.com/youtube/v3"
YT_UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status"
PROTECTED_MP4 = {"K023"}


def build_ep_regex(rows: list[list]) -> re.Pattern[str]:
    codes: set[str] = set()
    cfg_path = REPO_DIR / "series-config.json"
    if cfg_path.is_file():
        codes.update(s["code"] for s in json.loads(cfg_path.read_text("utf-8")))
    for r in rows:
        m = re.match(r"^([A-Z]+)", r[0])
        if m:
            codes.add(m.group(1))
    ordered = sorted(codes or {"K", "EW"}, key=lambda c: (-len(c), c))
    return re.compile(rf"\b((?:{'|'.join(re.escape(c) for c in ordered)})\d{{3,}})\b", re.I)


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
    with urllib.request.urlopen(req, timeout=int(os.environ.get("YT_TIMEOUT_SEC", "60"))) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    tok = data.get("access_token", "")
    if not tok:
        raise RuntimeError("YouTube OAuth refresh returned no access_token")
    return tok


def yt_get(path: str, token: str, timeout: int) -> dict:
    req = urllib.request.Request(f"{YT_API}/{path}", headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_channel_episodes(token: str, ep_re: re.Pattern[str], timeout: int, max_scan: int = 500) -> dict[str, dict]:
    ch = yt_get("channels?part=contentDetails&mine=true", token, timeout)
    items = ch.get("items", [])
    if not items:
        return {}
    uploads_id = items[0]["contentDetails"]["relatedPlaylists"]["uploads"]
    found: dict[str, dict] = {}
    page_token = ""
    scanned = 0
    while scanned < max_scan:
        params = {"part": "snippet,status", "playlistId": uploads_id, "maxResults": "50"}
        if page_token:
            params["pageToken"] = page_token
        data = yt_get(f"playlistItems?{urllib.parse.urlencode(params)}", token, timeout)
        for it in data.get("items", []):
            scanned += 1
            snip = it.get("snippet", {})
            title = snip.get("title", "")
            vid = snip.get("resourceId", {}).get("videoId", "")
            privacy = it.get("status", {}).get("privacyStatus", "")
            m = ep_re.search(title)
            if not (m and vid):
                continue
            ep_id = m.group(1).upper()
            cur = found.get(ep_id)
            if cur is None or (cur["privacy"] not in ("public", "unlisted") and privacy in ("public", "unlisted")):
                found[ep_id] = {"video_id": vid, "privacy": privacy, "title": title}
        page_token = data.get("nextPageToken", "")
        if not page_token:
            break
    return found


def is_oembed_ready(video_id: str, timeout: int) -> bool:
    url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    req = urllib.request.Request(url, headers={"User-Agent": "reel-lab-yt-sync"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status == 200
    except urllib.error.HTTPError:
        return False


def upload_mp4(ep_id: str, title: str, category: str, has_page: bool, mp4_path: Path, privacy: str, site_url: str, token: str, timeout: int) -> str:
    yt_title = re.sub(r"\s+", " ", f"{ep_id} {title}").strip()
    if len(yt_title) > 100:
        yt_title = yt_title[:99].rstrip() + "…"
    links = f"互動圖解：{site_url}#{ep_id}/read\n單集頁面：{site_url}#{ep_id}" if has_page else f"單集頁面：{site_url}#{ep_id}"
    desc = f"{yt_title}\n\n分類：{category}\n{links}\n#Shorts"
    meta = json.dumps(
        {
            "snippet": {"title": yt_title, "description": desc, "categoryId": "28", "defaultLanguage": "zh-Hant"},
            "status": {"privacyStatus": privacy, "selfDeclaredMadeForKids": False},
        }
    ).encode("utf-8")
    mp4_bytes = mp4_path.read_bytes()
    init_req = urllib.request.Request(
        YT_UPLOAD_URL,
        data=meta,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": str(len(mp4_bytes)),
            "X-Upload-Content-Type": "video/mp4",
        },
    )
    with urllib.request.urlopen(init_req, timeout=timeout) as resp:
        upload_url = resp.headers["Location"]
    put_req = urllib.request.Request(upload_url, data=mp4_bytes, method="PUT", headers={"Content-Type": "video/mp4", "Content-Length": str(len(mp4_bytes))})
    with urllib.request.urlopen(put_req, timeout=max(timeout, 180)) as resp:
        return json.loads(resp.read().decode("utf-8"))["id"]


def main() -> int:
    parser = argparse.ArgumentParser(description="同步多系列 YouTube 頻道影片至 dist/client/yt-map.js")
    parser.add_argument("--dry-run", action="store_true", help="僅檢視將同步或上傳的清單")
    parser.add_argument("--auto-upload", action="store_true", help="將尚未上傳的本機 MP4 上傳至 YouTube")
    parser.add_argument("--limit", type=int, default=int(os.environ.get("YT_DAILY_LIMIT", "5")), help="每次最多上傳支數")
    parser.add_argument("--keep-mp4", action="store_true", help="保留重複的本機 MP4")
    args = parser.parse_args()

    cid, csec, rtok = (os.environ.get(k, "").strip() for k in ("YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN"))
    if not (cid and csec and rtok):
        print("YouTube 憑證尚未設定，略過 YouTube 同步。")
        return 0

    timeout = int(os.environ.get("YT_TIMEOUT_SEC", "60"))
    auto_upload = args.auto_upload or os.environ.get("YT_AUTO_UPLOAD", "false").lower() == "true"
    privacy = os.environ.get("YT_PRIVACY", "public").strip() or "public"
    site_url = os.environ.get("YT_SITE_URL", "https://leharold.github.io/reel-lab/").strip()

    token = refresh_access_token(cid, csec, rtok)
    rows = json.loads((DIST_DIR / "catalog.js").read_text("utf-8").split("=", 1)[1])
    catalog_ids = {r[0] for r in rows}
    ep_re = build_ep_regex(rows)

    yt_map_path = DIST_DIR / "yt-map.js"
    yt_map: dict[str, str] = {}
    if yt_map_path.is_file():
        raw = yt_map_path.read_text("utf-8").strip()
        if "=" in raw:
            yt_map = json.loads(raw.split("=", 1)[1])

    channel_eps = fetch_channel_episodes(token, ep_re, timeout)

    if auto_upload and args.limit > 0:
        pending = [
            r for r in rows
            if r[0] not in yt_map and r[0] not in channel_eps and not (len(r) > 5 and r[5] == "page") and (DIST_DIR / f"{r[0]}.mp4").is_file()
        ]
        for r in pending[: args.limit]:
            ep_id, title, cat = r[0], r[1], r[2]
            has_page = not (len(r) > 5 and r[5] == "video")
            if args.dry_run:
                print(f"[DRY-RUN] 將上傳 {ep_id} ({title})")
                continue
            try:
                vid = upload_mp4(ep_id, title, cat, has_page, DIST_DIR / f"{ep_id}.mp4", privacy, site_url, token, timeout)
                channel_eps[ep_id] = {"video_id": vid, "privacy": privacy, "title": title}
                print(f"已上傳 YouTube {ep_id}: {vid}")
            except urllib.error.HTTPError as e:
                err_txt = e.read().decode("utf-8", errors="replace")
                if e.code == 403 and "quotaExceeded" in err_txt:
                    print("達到 YouTube 每日配額上限，已安全停止本次上傳。")
                    break
                print(f"上傳 {ep_id} 失敗 (HTTP {e.code})，繼續後續處理。", file=sys.stderr)

    added: list[str] = []
    skipped: list[str] = []
    for ep_id, info in sorted(channel_eps.items()):
        if ep_id not in catalog_ids or yt_map.get(ep_id) == info["video_id"]:
            continue
        vid = info["video_id"]
        if info["privacy"] in ("public", "unlisted") or is_oembed_ready(vid, timeout):
            yt_map[ep_id] = vid
            added.append(ep_id)
        else:
            skipped.append(ep_id)

    if args.dry_run:
        print(f"[DRY-RUN] 頻道比對可新增 {len(added)} 集，略過非公開 {len(skipped)} 集。")
        return 0

    sorted_map = dict(sorted(yt_map.items()))
    yt_map_path.write_text("const ytMap=" + json.dumps(sorted_map, ensure_ascii=False), "utf-8")

    pruned: list[str] = []
    if not args.keep_mp4:
        for ep_id in sorted_map:
            if ep_id in PROTECTED_MP4:
                continue
            mp4 = DIST_DIR / f"{ep_id}.mp4"
            if mp4.is_file():
                mp4.unlink()
                pruned.append(ep_id)

    print(f"YouTube 同步完成：共 {len(sorted_map)} 集（新增 {len(added)} 集，略過非公開 {len(skipped)} 集，清除重複 MP4 {len(pruned)} 支）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
