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

from sync_drive import strip_media_ver_tail

REPO_DIR = Path(__file__).resolve().parent
DIST_DIR = REPO_DIR / "dist" / "client"
TOKEN_URL = "https://oauth2.googleapis.com/token"
YT_API = "https://www.googleapis.com/youtube/v3"
YT_UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status"
PROTECTED_MP4 = {"K023"}
TA_CTX_WORDS = ("剖析各國軍隊", "空軍基地", "海軍基地", "軍港", "母港", "陣地", "防線", "司令部", "戰區", "飛地", "基地")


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


def norm_slug(text: str) -> str:
    s = re.sub(r"^(?:\d{8}(?:_\d{2})?_|\d{4}-\d{2}-\d{2}--\d{2}[_-]?)", "", text)
    s = re.sub(r"^(?:EP\.?\d+[_\-\s]+)", "", s, flags=re.I)
    s = strip_media_ver_tail(s)
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", " ", s.lower()).strip()


def build_match_index(rows: list[list]) -> dict:
    catalog_ids = {r[0] for r in rows}
    slug_to_eps: dict[str, list[str]] = {}
    ep_tokens: dict[str, set[str]] = {}
    for fname, field in (("drive-imported.json", "name"), ("ew-sources.json", "zip")):
        fpath = REPO_DIR / fname
        if not fpath.is_file():
            continue
        data = json.loads(fpath.read_text("utf-8"))
        for ep_k, v in data.items():
            if ep_k == "_skipped" or ep_k not in catalog_ids or not isinstance(v, dict):
                continue
            stem = Path(str(v.get(field, ""))).stem
            for raw_s in (stem, re.sub(r"_剖析各國軍隊及陣地$", "", stem)):
                k = norm_slug(raw_s)
                if k and len(k) >= 4:
                    lst = slug_to_eps.setdefault(k, [])
                    if ep_k not in lst:
                        lst.append(ep_k)
                    if fname == "drive-imported.json":
                        toks = {t for t in k.split() if len(t) >= 2}
                        if len(toks) >= 2:
                            ep_tokens.setdefault(ep_k, toks)
    for lst in slug_to_eps.values():
        lst.sort(key=lambda eid: (re.match(r"^([A-Z]+)", eid).group(1), int(re.search(r"(\d+)$", eid).group(1))))
    ta_by_ep: dict[int, str] = {}
    ta_rows: list[tuple[str, str]] = []
    for r in rows:
        if r[0].startswith("TA"):
            m = re.search(r"EP0*(\d+)", r[1], re.I)
            if m:
                ta_by_ep[int(m.group(1))] = r[0]
            core = re.sub(r"^EP\d+\s*", "", r[1]).split("｜")[0]
            ta_rows.append((r[0], re.sub(r"[^\u4e00-\u9fff]", "", core)))
    long_slugs = sorted(((k, v[0]) for k, v in slug_to_eps.items() if len(k) >= 6), key=lambda x: -len(x[0]))
    return {"slug_to_eps": slug_to_eps, "ep_tokens": ep_tokens, "ta_by_ep": ta_by_ep, "ta_rows": ta_rows, "long_slugs": long_slugs}


def match_video_episode(title: str, desc: str, ep_re: re.Pattern[str], idx: dict) -> tuple[str | None, int, str]:
    if "訪談室" in title:
        return None, 0, ""
    m = ep_re.search(title)
    if m:
        return m.group(1).upper(), 4, ""
    if "|" in title:
        tail = norm_slug(title.split("|")[-1])
        if tail in idx["slug_to_eps"]:
            return idx["slug_to_eps"][tail][0], 3, tail
        ttoks = {t for t in tail.split() if len(t) >= 2}
        if len(ttoks) >= 2:
            best_sc, best_ek = 0.0, None
            for ek, etoks in idx["ep_tokens"].items():
                inter = len(ttoks & etoks)
                sc = inter / len(ttoks | etoks) if inter >= 2 else 0.0
                if sc > best_sc:
                    best_sc, best_ek = sc, ek
            if best_ek and best_sc >= 0.55:
                return best_ek, 2, ""
    txt = f"{title} {desc}"
    if any(w in txt for w in TA_CTX_WORDS):
        m_ep = re.search(r"(?:^|[(\[|\s])EP\s*0*(\d+)(?:[)\]|_\s]|$)", txt, re.I)
        if m_ep and int(m_ep.group(1)) in idx["ta_by_ep"]:
            return idx["ta_by_ep"][int(m_ep.group(1))], 2, ""
        t_cjk = re.sub(r"[^\u4e00-\u9fff]", "", title)
        best_n, best_tid = 0, None
        for tid, c_cjk in idx["ta_rows"]:
            grams = {c_cjk[i : i + 3] for i in range(max(0, len(c_cjk) - 2))}
            sc = sum(1 for g in grams if g in t_cjk)
            if sc > best_n:
                best_n, best_tid = sc, tid
        if best_tid and best_n >= 2:
            return best_tid, 1, ""
    nt = norm_slug(title)
    for slug, sid in idx["long_slugs"]:
        if slug in nt:
            return sid, 2, ""
    return None, 0, ""


def fetch_channel_episodes(token: str, ep_re: re.Pattern[str], rows: list[list], timeout: int, max_scan: int = 2000) -> dict[str, dict]:
    ch = yt_get("channels?part=contentDetails&mine=true", token, timeout)
    items = ch.get("items", [])
    if not items:
        return {}
    idx = build_match_index(rows)
    uploads_id = items[0]["contentDetails"]["relatedPlaylists"]["uploads"]
    found: dict[str, dict] = {}
    multi_slug_vids: dict[str, list[tuple[str, str, str, str]]] = {}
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
            if not vid:
                continue
            ep_id, prio, matched_slug = match_video_episode(title, snip.get("description", ""), ep_re, idx)
            if not ep_id:
                continue
            if matched_slug and len(idx["slug_to_eps"].get(matched_slug, [])) > 1 and privacy in ("public", "unlisted"):
                multi_slug_vids.setdefault(matched_slug, []).append((snip.get("publishedAt", ""), vid, privacy, title))
                continue
            rank = (1 if privacy in ("public", "unlisted") else 0, prio)
            cur = found.get(ep_id)
            if cur is None or rank > cur["rank"]:
                found[ep_id] = {"video_id": vid, "privacy": privacy, "title": title, "rank": rank}
        page_token = data.get("nextPageToken", "")
        if not page_token:
            break
    for slug, raw_vids in multi_slug_vids.items():
        seen_v: set[str] = set()
        uniq_vids = []
        for item in sorted(raw_vids, key=lambda x: x[0]):
            if item[1] not in seen_v:
                seen_v.add(item[1])
                uniq_vids.append(item)
        for ep_id, (_, vid, privacy, title) in zip(idx["slug_to_eps"][slug], uniq_vids):
            found[ep_id] = {"video_id": vid, "privacy": privacy, "title": title, "rank": (1, 3)}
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

    channel_eps = fetch_channel_episodes(token, ep_re, rows, timeout, max_scan=int(os.environ.get("YT_MAX_SCAN", "2000")))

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
        if ep_id in yt_map and info.get("rank", (0, 0))[1] < 3:
            continue
        if info["privacy"] in ("public", "unlisted") or is_oembed_ready(vid, timeout):
            yt_map[ep_id] = vid
            added.append(ep_id)
        else:
            skipped.append(ep_id)

    by_series: dict[str, int] = {}
    for eid in yt_map:
        mc = re.match(r"^([A-Z]+)", eid)
        if mc:
            by_series[mc.group(1)] = by_series.get(mc.group(1), 0) + 1
    series_summary = ", ".join(f"{k}:{v}" for k, v in sorted(by_series.items()))

    if args.dry_run:
        print(f"[DRY-RUN] 頻道比對可新增 {len(added)} 集，略過非公開 {len(skipped)} 集（各系列總計：{series_summary}）。")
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
