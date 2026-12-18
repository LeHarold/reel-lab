from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse
import base64
import hashlib
import html
import json
import re
import shutil
import subprocess
import zipfile

try:
    from PIL import Image
except ImportError:
    Image = None

VENDOR_LIBS = {
    'cdn.tailwindcss.com': 'tailwind',
    'cdn.jsdelivr.net': 'chart',
    'unpkg.com': 'lucide',
}
CSP_META = (
    '<meta http-equiv="Content-Security-Policy" content="'
    "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; "
    "script-src 'unsafe-inline' 'unsafe-eval'; font-src data:; base-uri 'none'; form-action 'none'"
    '">'
    '<script>const episodeStorage={getItem(k){return this[k]??null},'
    'setItem(k,v){this[k]=v},removeItem(k){delete this[k]}}</script>'
)
BRIEF = {
    2: '一項少見事件即使通過初步檢驗，仍可能是誤判。貝氏思維提醒我們，解讀新證據前要先看事件本來有多常見。',
    4: '冷氣會比較室溫與設定溫度，再調整冷房強度。這種用結果修正下一步的過程，就是回饋控制。',
    8: '每天都一樣的天氣預報，通常帶來很少新消息。資訊熵描述的是得知結果前，平均有多少不確定性。',
    9: '一個和弦裡可以同時聽到好幾個音。傅立葉轉換把隨時間變化的聲音，換成各種頻率的組成。',
    10: '兩間店決定營業時間時，都要考慮對方的選擇。當任何一方單獨改變都無法讓自己更好，就達到了納許均衡。',
    12: '少數車站串起大量路線，多數車站只有幾條連線。複雜網路研究這些連結如何影響整體的運作。',
    14: '在旋轉的遊樂設施上看一顆直線滾動的球，路徑看起來會彎曲。科氏力就是在旋轉座標中描述這種現象的方式。',
    17: '只訪問成功的創業者，會漏掉做過相同選擇卻失敗的人。倖存者偏差的關鍵，在於誰沒有出現在樣本裡。',
    24: '一份文稿經過作者、編輯與校對，仍可能留下錯字。瑞士乳酪模型用重疊的孔洞描述多道檢查同時漏失的情形。',
    30: '把篩選標準放寬，通常會找出更多正例，也會增加誤報。ROC 曲線把不同門檻下的兩種比例畫在同一張圖上。',
    47: '當幾份會議紀錄互相矛盾，大家如何取得一致結論？分散式系統也面臨類似問題，這就是共識研究的起點。',
    48: '影片裡車輪看似倒轉，是時間取樣造成的錯覺。離散畫面有時能對應到不只一種真實運動。',
    50: '數位錄音用一連串數字表示連續聲波。取樣定理說明，對頻寬有限的訊號，取樣頻率與可還原的細節有什麼關係。',
    53: '救護車駛過時，耳中的音調從高變低。聲源和聽者相對運動，會改變聽者接收到的頻率。',
}
K_CATEGORIES = {
    '心理與學習': {7, 11, 17, 18, 29, 33, 35, 37, 41},
    '自然科學': {6, 14, 15, 20, 23, 31, 32, 34, 39, 40, 53, 54},
    '經濟與決策': {3, 5, 10, 13, 16, 19, 22, 26, 36, 38},
    '工程與資訊': {4, 8, 9, 12, 21, 24, 25, 30, 47, 48, 49, 50},
}
EXCERPT_FILTER = (
    '雷達|武器|砲|軍|彈|戰機|攻擊|戰爭|干擾|敵|防空|戰術|空戰|擊落|轟炸|裝甲|駭客|飛控|射擊|'
    '戰場|電戰|入侵|戰鬥|攔截|盲速|盲區|匿蹤|欺騙|戰艦|戰車|艦|戰略|飛行員|電子戰|按下|滑桿|拖曳|點擊|下方|上圖|下圖|切換'
)
EXCERPT_PICKS = {
    2: [1, 2, 4], 4: [1, 2, 4, 5, 6], 8: [0, 1, 2, 3], 9: [0, 1, 3],
    10: [3, 0, 1], 12: [2], 14: [0, 3, 4], 17: [3, 4], 24: [0, 1, 2, 4],
    30: [6, 7], 47: [0, 2], 48: [3, 4, 7], 50: [1], 53: [1, 5],
}


def find_ffmpeg():
    return shutil.which('ffmpeg') or str(next(Path('../reel-tools/imageio_ffmpeg/binaries').glob('*.exe')))


def read_zip_entry(zf, ext):
    return next(zf.read(n) for n in zf.namelist() if n.endswith(ext))


def extract_ew_title(raw_html):
    m = re.search(r'<title>(.*?)</title>', raw_html, re.S | re.I)
    raw_t = html.unescape(m.group(1)).strip() if m else ''
    clean = re.sub(r'^(?:電戰前沿圖解|EW\s*Brief)\s*#\d+\s*[｜|—–-]\s*', '', raw_t, flags=re.I)
    return re.sub(r'\s+', ' ', clean).strip()


def optimize_jpeg_data_uris(text, max_w, ff_path):
    pattern = re.compile(r'data:image/(jpe?g|png);base64,([A-Za-z0-9+/=]+)', re.I)

    def shrink(match):
        fmt, b64 = match.group(1).lower(), match.group(2)
        raw = base64.b64decode(b64)
        if len(raw) <= 80_000:
            return match.group(0)
        is_png = fmt == 'png'
        args = (
            [ff_path, '-loglevel', 'error', '-f', 'png_pipe', '-i', 'pipe:0', '-vf', f"scale='min({max_w},iw)':-2", '-compression_level', '9', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1']
            if is_png
            else [ff_path, '-loglevel', 'error', '-f', 'mjpeg', '-i', 'pipe:0', '-vf', f"scale='min({max_w},iw)':-2", '-q:v', '6', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1']
        )
        res = subprocess.run(args, input=raw, capture_output=True)
        out = res.stdout
        valid = out.startswith(b'\x89PNG') if is_png else (out.startswith(b'\xff\xd8') and out.endswith(b'\xff\xd9'))
        if res.returncode == 0 and valid and len(out) < len(raw):
            mime = 'png' if is_png else 'jpeg'
            return f'data:image/{mime};base64,' + base64.b64encode(out).decode('ascii')
        return match.group(0)

    return pattern.sub(shrink, text)


def sanitize_html(raw_html, optimize_img=False, max_w=1600, ff_path=None):
    text = re.sub(r'@import\s+url\([^)]*\)\s*;?', '', raw_html, flags=re.I)
    text = re.sub(r'<link\b[^>]*fonts\.g(?:oogleapis|static)\.com[^>]*>', '', text, flags=re.I)
    text = re.sub(
        r'<script[^>]+src=["\']https://([^"\']+)["\'][^>]*>\s*</script>',
        lambda m: '<!--' + VENDOR_LIBS[m[1].split('/')[0]] + '-->',
        text,
        flags=re.I,
    )
    if re.search(r'<script\b[^>]*\bsrc\s*=', text, re.I):
        raise ValueError('Unexpected external <script src> remaining after vendor replacement')
    text = text.replace('localStorage', 'episodeStorage')
    text, n = re.subn(r'(<head\b[^>]*>)', r'\1' + CSP_META, text, count=1, flags=re.I)
    if n != 1:
        raise ValueError('Missing <head> tag for CSP injection')
    if optimize_img:
        text = optimize_jpeg_data_uris(text, max_w, ff_path)
    assert 'Content-Security-Policy' in text
    assert not re.search(r'<script\b[^>]*\bsrc\s*=', text, re.I)
    assert not re.search(r'fonts\.g(?:oogleapis|static)\.com', text, re.I)
    return text


def remux_mp4_and_poster(mp4_bytes, v_path, im_path, ff_path, overwrite_poster=True):
    v_tmp = v_path.with_name(v_path.stem + '.tmp.mp4')
    v_tmp.write_bytes(mp4_bytes)
    try:
        subprocess.run(
            [ff_path, '-loglevel', 'error', '-y', '-i', str(v_tmp), '-c', 'copy', '-movflags', '+faststart', str(v_path)],
            check=True,
        )
    finally:
        v_tmp.unlink(missing_ok=True)

    if overwrite_poster or not im_path.exists():
        for ss in ('1.8', '0.5'):
            res = subprocess.run(
                [ff_path, '-loglevel', 'error', '-y', '-ss', ss, '-i', str(v_path), '-frames:v', '1', '-vf', 'scale=432:-2', '-q:v', '3', str(im_path)],
                capture_output=True,
            )
            if res.returncode == 0 and im_path.exists() and im_path.stat().st_size > 1000:
                break
        assert im_path.exists() and im_path.stat().st_size > 1000, f'Poster generation failed for {v_path.stem}'


def write_lesson_js(raw_html, out_path, optimize_img=False, max_w=1600, ff_path=None):
    sanitized = sanitize_html(raw_html, optimize_img=optimize_img, max_w=max_w, ff_path=ff_path)
    payload = (
        json.dumps(sanitized, ensure_ascii=False)
        .replace('</', '<\\/')
        .replace('\u2028', '\\u2028')
        .replace('\u2029', '\\u2029')
    )
    out_path.write_text(f'lesson({payload},1)', 'utf8')


def build_k_episodes(src, d, times, ff_path, optimize_img=True, max_w=1600, missing_only=False):
    files = sorted(src.glob('*.zip'))
    lock = Path('approved.json')
    if not lock.exists():
        assert len(files) == 54
        lock.write_text(
            json.dumps(
                {
                    f'K{i:03}': [
                        p.stem[15:],
                        hashlib.sha256(p.read_bytes()).hexdigest()
                        if i not in {2, 4, 8, 9, 10, 12, 14, 17, 24, 30, 47, 48, 50, 53}
                        else None,
                    ]
                    for i, p in enumerate(files, 1)
                },
                ensure_ascii=False,
                indent=1,
            ),
            'utf8',
        )
    approved = json.loads(lock.read_text('utf8'))
    lookup = {hashlib.sha256(p.read_bytes()).hexdigest(): p for p in files}
    sheet = Image.new('RGB', (960, 1080)) if (Image is not None and not missing_only) else None
    j = 0
    for key, (title, h) in approved.items():
        if not h:
            continue
        v = d / (key + '.mp4')
        im = d / (key + '.jpg')
        js = d / (key + '.js')
        if missing_only and v.exists() and im.exists() and js.exists():
            j += 1
            continue
        with zipfile.ZipFile(lookup[h]) as z:
            remux_mp4_and_poster(read_zip_entry(z, '.mp4'), v, im, ff_path, overwrite_poster=missing_only)
            if sheet is not None:
                a = Image.open(im)
                a.thumbnail((120, 216))
                sheet.paste(a, (j % 8 * 120, j // 8 * 216))
            j += 1
            raw_html = read_zip_entry(z, '.html').decode('utf8')
            write_lesson_js(raw_html, js, optimize_img=optimize_img, max_w=max_w, ff_path=ff_path)
    if sheet is not None:
        sheet.save('../check.jpg')

    rows = []
    for key, (title, h) in approved.items():
        i = int(key[1:])
        cat = next((k for k, ids in K_CATEGORIES.items() if i in ids), '數學與統計')
        rows.append([key, title, cat, '' if h else BRIEF[i]])
    for row, stamp in zip(rows, times[:54]):
        row.append(stamp)
    for i, p in enumerate(files, 1):
        if i not in EXCERPT_PICKS or approved[f'K{i:03}'][1]:
            continue
        with zipfile.ZipFile(p) as z:
            t = read_zip_entry(z, '.html').decode('utf8')
        lines = [html.unescape(re.sub(r'<[^>]*>', '', x)).strip() for x in re.findall(r'<p\b[^>]*>(.*?)</p>', t, re.S)]
        lines = [re.sub(r'\s+', ' ', x) for x in lines if len(x) > 46 and not re.search(EXCERPT_FILTER, x)]
        rows[i - 1].append([lines[n] for n in EXCERPT_PICKS[i]])
    return rows


def load_or_create_ew_sources(ew_dir, ew_times):
    ew_zips = sorted(ew_dir.rglob('*.zip'))
    assert len(ew_zips) == 58
    for z_path, stamp in zip(ew_zips, ew_times):
        assert z_path.stem[:14] == stamp, f'Stamp mismatch for {z_path.name}: {z_path.stem[:14]} != {stamp}'

    sources_path = Path('ew-sources.json')
    by_hash = {hashlib.sha256(p.read_bytes()).hexdigest(): p for p in ew_zips}
    if sources_path.exists():
        sources = json.loads(sources_path.read_text('utf8'))
        assert len(sources) == 58
        for idx in range(1, 59):
            key = f'EW{idx:03}'
            assert key in sources and sources[key]['sha256'] in by_hash
        return sources, by_hash

    sources = {}
    for idx, (z_path, stamp) in enumerate(zip(ew_zips, ew_times), 1):
        h = hashlib.sha256(z_path.read_bytes()).hexdigest()
        with zipfile.ZipFile(z_path) as zf:
            title = extract_ew_title(read_zip_entry(zf, '.html').decode('utf8'))
        sources[f'EW{idx:03}'] = {
            'title': title,
            'stamp': stamp,
            'zip': z_path.relative_to(ew_dir).as_posix(),
            'sha256': h,
            'version': 'original',
        }
    sources_path.write_text(json.dumps(sources, ensure_ascii=False, indent=1), 'utf8')
    return sources, by_hash


def process_ew_episode(item, d, by_hash, ff_path, optimize_img, max_w):
    key, info = item
    z_path = by_hash[info['sha256']]
    with zipfile.ZipFile(z_path) as zf:
        mp4_bytes = read_zip_entry(zf, '.mp4')
        raw_html = read_zip_entry(zf, '.html').decode('utf8')

    remux_mp4_and_poster(mp4_bytes, d / f'{key}.mp4', d / f'{key}.jpg', ff_path, overwrite_poster=True)
    write_lesson_js(raw_html, d / f'{key}.js', optimize_img=optimize_img, max_w=max_w, ff_path=ff_path)

    stale_html = d / f'{key}.html'
    if stale_html.exists():
        stale_html.unlink()
    return key


def ensure_vendor_libs(d, force=False):
    for name in ('tailwind', 'chart', 'lucide'):
        out = d / f'{name}.js'
        if force or not out.exists():
            b = Path('vendor', f'{name}.js').read_bytes()
            out.write_text('libs.' + name + '="' + base64.b64encode(b).decode() + '"', 'utf8')


def main():
    parser = argparse.ArgumentParser(description='Build 知識放映室 static assets')
    parser.add_argument('--ew-only', action='store_true', help='Skip #K media rebuild and preserve K rows')
    parser.add_argument('--k-missing', action='store_true', help='Only build missing #K episodes and preserve EW')
    parser.add_argument('--raw-images', action='store_true', help='Keep uncompressed embedded 2K JPEGs in HTML')
    parser.add_argument('--max-img-width', type=int, default=1600, help='Max width for large inline JPEGs (default: 1600)')
    args = parser.parse_args()

    src = Path.home() / 'Downloads' / '新增資料夾' / 'random_topics_54_episodes_individual_zips'
    ew_dir = Path.home() / 'Downloads' / '新增資料夾' / 'ew'
    d = Path('dist/client')
    ff_path = find_ffmpeg()

    stamps_path = Path('timestamps.json')
    if not stamps_path.exists() or len(json.loads(stamps_path.read_text('utf8'))) < 112:
        stamps_path.write_text(
            json.dumps([p.stem[:14] for p in sorted(src.glob('*.zip')) + sorted(ew_dir.rglob('*.zip'))]),
            'utf8',
        )
    times = json.loads(stamps_path.read_text('utf8'))
    assert len(times) == 112

    existing = json.loads((d / 'catalog.js').read_text('utf8').split('=', 1)[1]) if (d / 'catalog.js').exists() else []
    if args.ew_only:
        k_rows = existing[:54]
        assert len(k_rows) == 54 and all(r[0].startswith('K') for r in k_rows)
    else:
        k_rows = build_k_episodes(
            src, d, times, ff_path, optimize_img=not args.raw_images, max_w=args.max_img_width, missing_only=args.k_missing
        )

    ensure_vendor_libs(d, force=not args.ew_only and not args.k_missing)

    if args.k_missing:
        ew_rows = existing[54:]
        assert len(ew_rows) == 58 and all(r[0].startswith('EW') for r in ew_rows)
    else:
        sources, by_hash = load_or_create_ew_sources(ew_dir, times[54:])
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(
                pool.map(
                    lambda item: process_ew_episode(
                        item, d, by_hash, ff_path, optimize_img=not args.raw_images, max_w=args.max_img_width
                    ),
                    sources.items(),
                )
            )
        ew_rows = [[key, sources[key]['title'], '電磁與科技', '', sources[key]['stamp']] for key in sorted(sources)]

    (d / 'catalog.js').write_text('const catalog=' + json.dumps(k_rows + ew_rows, ensure_ascii=False), 'utf8')
    print(f'Built {len(k_rows)} K + {len(ew_rows)} EW episodes')


if __name__ == '__main__':
    main()
