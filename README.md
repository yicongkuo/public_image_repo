# GitHub 圖床上傳 & jsDelivr CDN 工具

純前端、淺色主題、零外部函式庫相依的本機網頁工具。

## 檔案結構

- `index.html`：主頁面（直接用瀏覽器雙擊開啟即可，支援完全離線開啟）
- `styles.css`：淺色佈景主題樣式（無外部字型、無 CDN CSS）
- `app.js`：純原生 JavaScript（無外部 JS 函式庫）
- `oauth-proxy-worker.js`：選用，若需「標準 GitHub OAuth 跳轉登入」可部署至 Cloudflare Workers

## 三種 GitHub 授權登入方式

1. **快速登入 GitHub（推薦，免架伺服器）**：點擊按鈕開啟預填 `public_repo` 權限的 GitHub 授權頁，產生金鑰貼回即登入，並自動載入 Public Repo、分支與 Issue 清單供下拉選取。
2. **GitHub OAuth 登入（選用）**：搭配 `oauth-proxy-worker.js` 與 GitHub OAuth App，支援標準 OAuth 2.0 跳轉登入（需透過 `http://localhost` 或 HTTPS 網頁開啟，不可為 `file://`）。
3. **手動輸入 Fine-grained PAT**：可限制僅授權單一圖床 Repo 的 `Contents: Read and write`（及選用 `Issues: Read and write`）。

## 離線支援說明

- 頁面載入、淺色介面、本機圖片壓縮預覽、上傳紀錄檢視與「GitHub Raw → jsDelivr CDN 網址轉換器」皆 **100% 離線可用**。
- 僅在實際執行「登入 GitHub / 推送圖片至 GitHub API」時需要網路連線。

