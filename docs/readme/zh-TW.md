<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Marl Nest 應用程式圖示" />

<h1>Marl Nest</h1>

<p><strong>多個 AI 模型，一個團隊，一份答案。</strong></p>

<p>把常用的大模型放進同一個群組：給每個模型一個角色和名字，像同事一樣分工合作，最後由秘書彙整成一份統一答案。資料與金鑰只留在你的電腦上。</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="授權：AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="資料：本機優先" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="平台：Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="執行環境：Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="介面語言：19 種，含由右至左排版" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <strong>繁體中文</strong> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## 這是什麼

Marl Nest 是一款 Windows 桌面應用程式。你把常用的大模型接進來，為它們建立成員——同一個模型也能在不同角色上扮演不同人物——然後組成團隊聊天室，並指派一位秘書。

- **單人對話**：隨時單獨找任何一個模型聊，訊息可引用回覆，引用內容會進入模型上下文。
- **團隊聊天室**：不 @ 任何人時全員逐輪發言；@ 某位成員時只由該成員回答；派出的任務進入任務板，由秘書彙整結果。
- **成員與角色**：內建預設角色，也支援自訂；每位成員有自己的提示詞、記憶與技能。
- **模型供應商**：內建 OpenAI、Anthropic、Google Gemini、OpenRouter、DeepSeek、通義千問、智譜 GLM、Moonshot Kimi、豆包 火山方舟、MiniMax、SiliconFlow、xAI Grok 與 Ollama 預設，也支援任何 OpenAI 相容介面；每個模型可設單價與上下文視窗。
- **附件與技能**：對話框可傳送檔案、圖片與影片；成員可掛載技能包（`SKILL.md` 與參考檔案），匯入前必須確認風險，技能腳本一律不執行。
- **記憶與主動任務**：成員會記住你交代過的事；排程任務到點主動發訊息，建立與啟用前會提示 Token 消耗。
- **儀表板與額度**：Token、費用、延遲、任務量以圖表呈現；可設用量上限，剩餘 10% 時預警確認，接近耗盡直接強制停止。
- **浮動視窗**：置頂小視窗顯示目前用量與剩餘額度，也能選對話、@成員、直接發訊息。
- **本機優先**：對話與用量存在本機 SQLite；API Key 經系統安全儲存加密，只留在主程序，介面僅顯示末幾碼；支援白天與夜晚雙主題，以及 19 種介面語言（含阿拉伯語由右至左）。

> 不需要帳號，資料不經過任何中轉伺服器：模型請求由你的電腦直接送往你設定的供應商。

## 下載與執行

**安裝檔**：前往 [Releases](../../releases) 下載 Windows 安裝檔（Windows 10 / 11，x64）。

**從原始碼執行**（Node.js 20 或更新版本）：

```bash
npm install
npm run dev      # 開發模式
npm run build    # 建置三段產物
npm run dist     # 產生 Windows 安裝檔
```

其餘指令見 [package.json](../../package.json)，打包與初步驗證步驟見 [docs/SMOKE.md](../SMOKE.md)。

## 授權

社群版以 **AGPL-3.0-only** 發布，全文見 [LICENSE](../../LICENSE)。你可以自由使用、修改與散布；如果修改後透過網路向他人提供服務，同樣須依 AGPL 公開對應原始碼。

企業版是獨立的付費功能集，依**商業授權**提供且不開放原始碼，不影響社群版的完整可用。商業授權、商標使用與其他合作請聯絡專案維護者。

提交貢獻前請閱讀 [CONTRIBUTING.md](../../CONTRIBUTING.md) 並簽署 [CLA.md](../../CLA.md)。「Marl Nest」名稱與圖示的使用規則見 [TRADEMARK.md](../../TRADEMARK.md)，第三方元件授權見 [NOTICE.md](../../NOTICE.md)。

## 參與貢獻

- 在 Issue 中回報問題或提出建議，附上版本號與重現步驟
- Fork 專案，建立分支修改後提交 Pull Request
- 首次貢獻需簽署 CLA，流程見 CONTRIBUTING.md
- 提交前執行 `npm run typecheck`、`npm run lint`、`npm run lint:no-emoji`、`npm run i18n:check` 與 `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · 多個 AI 模型，一個團隊，一份答案。</sub></p>

</div>
