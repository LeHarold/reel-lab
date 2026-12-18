# 知識放映室

線上網站（GitHub Pages）：https://leharold.github.io/reel-lab/
GitHub 倉庫：https://github.com/LeHarold/reel-lab

直接開啟 `dist/client/index.html`，或執行 `python -m http.server 5192 --bind 127.0.0.1 --directory dist/client` 本機預覽。首頁後加 `#K023` 或 `#EW001` 即為單集，`#K023/read`、`#EW001/read` 直達互動圖解頁。支援 Android / iOS PWA 安裝與離線閱讀。

## GitHub Actions 雲端自動同步（Drive＋YouTube 雙憑證隔離）

`.github/workflows/sync.yml` 每天台灣時間 `09:00`（UTC `01:00`）自動執行，也可在 GitHub Actions 頁面手動一鍵觸發 **Run workflow**，完成後自動觸發 `.github/workflows/pages.yml` 部署上線：

- **`sync_drive.py`**：僅使用 `GDRIVE_*` 憑證（`drive.readonly`）掃描 Google Drive 資料夾內的 `.zip` 或成對 `.html`＋`.mp4`，自動遞增分配 `EW`／`K` 編號、隔離 HTML、壓縮內嵌圖片、擷取封面並寫入 `catalog.js`。
- **`sync_youtube.py`**：僅使用 `YT_*` 憑證（`youtube.upload` + `youtube.readonly`）掃描頻道內標題含編號（如 `EW008`、`K055`）的已公開／不公開影片，自動填入 `dist/client/yt-map.js` 並清除對應重複 `.mp4`（保留 `K023.mp4` 作為 API 測試夾具）；啟用 `YT_AUTO_UPLOAD=true` 時亦可依每日配額自動將新 `.mp4` 上傳至 YouTube。

### 設定 GitHub Secrets 與 Variables（僅需設定一次）

1. 在本機以 `../reel-yt/setup_cloud_auth.py` 分別完成兩個帳號授權（憑證隔離存於 `%LOCALAPPDATA%\ReelLab-Drive\` 與 `%LOCALAPPDATA%\ReelLab-YT\`）：
   ```powershell
   python ..\reel-yt\setup_cloud_auth.py auth-drive
   python ..\reel-yt\setup_cloud_auth.py auth-youtube
   python ..\reel-yt\setup_cloud_auth.py status
   ```
2. 前往 GitHub 倉庫 **Settings → Secrets and variables → Actions → Secrets**，用 `copy` 指令直接複製貼入這 6 個 Secrets（不會印出金鑰）：
   ```powershell
   python ..\reel-yt\setup_cloud_auth.py copy GDRIVE_CLIENT_ID
   python ..\reel-yt\setup_cloud_auth.py copy GDRIVE_CLIENT_SECRET
   python ..\reel-yt\setup_cloud_auth.py copy GDRIVE_REFRESH_TOKEN
   python ..\reel-yt\setup_cloud_auth.py copy YT_CLIENT_ID
   python ..\reel-yt\setup_cloud_auth.py copy YT_CLIENT_SECRET
   python ..\reel-yt\setup_cloud_auth.py copy YT_REFRESH_TOKEN
   ```
3. 切到同一頁的 **Variables** 分頁，新增：
   - `GDRIVE_EW_FOLDER_ID`：Google Drive 中存放 EW 檔案的資料夾 ID 或網址
   - `GDRIVE_K_FOLDER_ID`：Google Drive 中存放 K 檔案的資料夾 ID 或網址（可選）
   - `YT_AUTO_UPLOAD`（可選）：`true` 或 `false`（預設 `false`，僅掃描頻道導入網址；設為 `true` 則同步自動上傳新影片）
   - `YT_DAILY_LIMIT`（可選）：每次最多上傳支數，預設 `5`

## 本機建置與驗證

- **重整全部素材**：`python build.py`；**僅對齊重建 58 集 EW 原稿**：`python build.py --ew-only`；**僅補齊缺少的 K 集數**：`python build.py --k-missing`。
- **驗證測試**：`node test.cjs` 與 `node test-api.mjs`。需要 Python 3、FFmpeg（`PATH` 或相鄰 `reel-tools` 目錄）；`vendor/` 內建離線版 Tailwind 3.4.17、Chart.js 4.4.1 與 Lucide 0.460.0。
