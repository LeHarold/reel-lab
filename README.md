# 知識放映室

線上網站（GitHub Pages）：https://leharold.github.io/reel-lab/
GitHub 倉庫：https://github.com/LeHarold/reel-lab

直接開啟 `dist/client/index.html`，或執行 `python -m http.server 5192 --bind 127.0.0.1 --directory dist/client` 本機預覽。首頁後加 `#K023` 或 `#EW001` 即為單集，`#K023/read`、`#EW001/read` 直達互動圖解頁。

## 靜態建置與驗證

- **重整全部素材**：在本目錄執行 `python build.py`，再執行 `node test.cjs` 與 `node test-api.mjs`。需要 Python 3、FFmpeg（`PATH` 或相鄰 `reel-tools` 目錄）；`vendor/` 內建離線版 Tailwind 3.4.17、Chart.js 4.4.1 與 Lucide 0.460.0。
- **僅對齊重建 58 集 EW 原稿**：執行 `python build.py --ew-only`，依 `ew-sources.json` 與 `timestamps.json` 從原始 ZIP 匯入原片、擷取原片封面，並將原始互動頁移除外部字型與 CDN 後隔離打包為 `dist/client/EWxxx.js`（預設將大於 300 KB 的內嵌 JPEG 壓縮至寬度上限 1600px，可用 `--raw-images` 保留原始未壓縮圖）。
- `approved.json` 固定 `#K` 編號、標題及核准 ZIP 的 SHA-256；`ew-sources.json` 固定 `#EW` 編號、原標題、時段與原 ZIP SHA-256；`timestamps.json` 保留兩組按檔名排序的原始時段。勿重新產生編號。
- 系列入口為 `#K` 與 `#EW`，首頁預設 `#K`。兩區搜尋和隨機選集各自獨立。

## GitHub Pages 自動部署

推送至 `main` 分支時，`.github/workflows/pages.yml` 會自動執行 `node test.cjs` 與 `node test-api.mjs`，並將 `dist/client/` 部署至 GitHub Pages（靜態託管全部 112 集）。`app.js` 在 `.github.io` 網域會略過動態 `/api/v1/episodes` 請求。若需使用 Worker 與 R2 動態上架端點（`dist/server/index.js`），則須同時部署 `dist/server` 與 `dist/client`。
