# 知識放映室
直接開啟 dist/client/index.html，或用 Python 3 執行 python -m http.server 5192 --bind 127.0.0.1 --directory dist/client。正式站以 Worker 與 R2 儲存新集數，必須同時部署 dist/server 和 dist/client。首頁後加 #K023 即為單集，#K023/read 直達互動頁。
在本目錄執行 python build.py 重新匯入，再執行 node test.cjs。需要 Python 3、Pillow、FFmpeg（PATH 或相鄰 reel-tools 目錄）。vendor 來自原頁的 Tailwind CDN 3.4.17、Chart.js 4.4.1 和 Lucide 0.460.0。
approved.json 固定 K 編號、標題及核准 ZIP 的 SHA256。空值代表不輸出原媒體。timestamps.json 保留兩組按檔名排序的原始時段。勿重新產生編號。14 段節選固定對應原檔排序，修改來源後應重新核對。EW 只取時段與自撰簡介。互動頁使用 sandbox 與記憶體暫存，重開會還原主題。
新增完整集時先審查所有媒體，將新 K 編號、標題和雜湊加入 approved.json，在 timestamps.json 的 EW 時段之前插入對應時間，在 build.py 補分類。更新舊集需重新產生對應 jpg。發布前核對 dist 不含舊版或已撤下的內容。
系列入口為 #K 與 #EW，首頁預設 K。兩區搜尋和隨機選集各自獨立。

EW 公開科普改編版使用 catalog.js 的文字、ew-quiz.txt 及 ew-template.html。執行 build.py 後用 Windows PowerShell 7 執行 ./narrate.ps1，再用 Python 執行 make_ew.py 和 lessons.py，最後執行 node test.cjs 和 node test-api.mjs。MP4 使用離線 Hanhan 語音及 FFmpeg。原始 EW 影片與原互動稿未包含於此專案。
