# 步步 bubu

一人開發者的多專案地圖。

同時有好幾個網站專案、一直冒出新點子，卻看不到它們有沒有在前進，只剩 GA 數字可以看？步步會從你本來就在用的地方（Notion、Git、GA）**自動記下推進**，每天給你**一小步**，新點子先**停車**，檢查點到了讓你決定**繼續、縮小範圍，或先停車**。

## 先試試看

**https://shiki0akira.github.io/bubu/** ，手機、電腦都能開，不用註冊。

線上試用版的資料只存在你自己的瀏覽器。它沒有接 AI，也不需要 API 金鑰：可以用內建範本，或把提示詞貼給你自己的 ChatGPT、Claude，再把回答貼回來。自動讀 Git、Notion 和直接叫 Claude，要裝下面的電腦版。

## 特色

- **本機優先**：資料只存在你電腦的 `~/.bubu`，不上傳。
- **不用付 AI 費用**：AI 用你自己的 Claude（Claude Code 外掛）。
- **不打卡、不打分數**：看推進，不看 GA 分數；停車不是失敗。

> 狀態：v0.1，作者自己在用。安裝精靈和文件還在做（v1.0）。

## 需求

- Node.js 23.6 以上
- Git（要讀 repo 的話）
- Claude Code（要用 AI 簡報、自動記錄的話，選用）

## 開始

```bash
npm install
node bin/bubu.js start        # 打開 http://localhost:4747
```

第一次啟動會建立 `~/.bubu/config.json`。

### 裝成電腦上的 App

用 Edge 或 Chrome 打開 http://localhost:4747 ，按網址列右邊的「安裝」圖示（或選單 →「應用程式」→「將此網站安裝為應用程式」）。之後從開始選單打開「步步」，就是一個獨立視窗。在工作列圖示按右鍵，可以直接跳到「今天的一小步」或「丟一個點子」。

App 只是畫面，資料來自本機服務，所以 `bubu start` 要開著（還沒開時 App 會告訴你怎麼啟動）。

### 放進專案（一次放多個）

寫一個 `projects.json`（範例見 `docs/projects.example.json`），然後：

```bash
node bin/bubu.js import projects.json
node bin/bubu.js sync          # 從 Notion、Git、GA 抓資料
node bin/bubu.js brief         # 看今天的簡報
```

### 資料來源

| 來源 | 會抓什麼 | 設定 |
|---|---|---|
| Git | 最近 30 天的 commit → 推進；`BACKLOG.md` 的 `- [ ]` → 下一步 | 專案的 `sources.git.path` |
| Notion | 完成的任務 → 推進；進行中／未開始 → 下一步 | 在 Notion 建一個「內部整合」，把計畫資料庫分享給它；金鑰放 `config.json` 的 `notion.<名字>` |
| GA4（選用） | 每天瀏覽數，只在檢查點當證據 | 服務帳戶（唯讀）金鑰檔路徑放 `config.json` 的 `ga4.keyFile` |

不同 email 的 Notion：每個工作區建一個整合，`config.json` 裡放多組金鑰，專案用 `sources.notion.workspace` 指定用哪一組。

### Claude Code 外掛

```bash
claude mcp add bubu -- node /完整路徑/bubu/bin/bubu.js mcp
```

或把 `plugin/` 當成外掛安裝。之後在 Claude Code 說「步步」就會給你早上簡報；工作中完成的事、冒出的點子，Claude 會幫你記。

## 隱私

- 所有資料在 `~/.bubu/bubu.db`（SQLite），金鑰在 `~/.bubu/config.json`，都不進 git、不上傳。
- 本機服務只聽 `127.0.0.1`，並擋掉其他網站的請求。
- 沒有任何追蹤或統計。

## 開發

```bash
npm test          # 測試
npm run typecheck # 型別檢查
npm run build:web # 產生線上試用版到 dist/
```

程式結構：`src/core`（地圖規則）、`src/store`（SQLite）、`src/connectors`（Notion／Git／GA）、`src/server`（本機服務）、`src/mcp`（給 Claude 的工具）、`dashboard/`（儀表板）、`web/`（線上試用版：同一套規則在瀏覽器裡跑）、`plugin/`（Claude Code 外掛）。

## 授權

MIT

## 讓 AI 規劃地圖

- **在 App 裡**：專案頁按「讓 AI 規劃」，拖進 .md 或寫幾句想法。步步會叫你電腦上的 Claude Code（先執行一次 `claude auth login`），不用 API 金鑰。你選的文件和最近的進度會傳給你自己的 Claude 帳號。
- **在 Claude Code 對話裡**：註冊 MCP 之後說「用步步幫我規劃 <專案>」，提案會出現在 App。
- 提案要你改過、按同意才會生效。
- `config.json` 可以設定 `"ai": { "command": "claude", "model": "sonnet" }`。

## Windows 一鍵啟動

點兩下 `start-bubu.cmd`：服務沒開就先開，再用獨立視窗打開步步。
