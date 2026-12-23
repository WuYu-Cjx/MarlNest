<div align="center">

<img src="assets/readme/icon.png" width="168" alt="Marl Nest 应用图标" />

<h1>Marl Nest</h1>

<p><strong>多个 AI 模型，一个团队，一份答案。</strong></p>

<p>把常用的大模型装进同一个工作群：给每个模型一个岗位和名字，像同事一样分工协作，最后由秘书汇总成一份统一答案。数据与密钥只留在你的电脑上。</p>

<p>
  <img src="assets/readme/badge-license.svg" height="26" alt="许可证：AGPL-3.0-only" />
  <img src="assets/readme/badge-data.svg" height="26" alt="数据：本地优先" />
  <img src="assets/readme/badge-platform.svg" height="26" alt="平台：Windows x64" />
  <img src="assets/readme/badge-runtime.svg" height="26" alt="运行时：Electron 33" />
  <img src="assets/readme/badge-languages.svg" height="26" alt="界面语言：19 种，含从右到左排版" />
</p>

<p>
  <strong>简体中文</strong> · <a href="docs/readme/zh-TW.md">繁體中文</a> · <a href="docs/readme/en.md">English</a> · <a href="docs/readme/ja.md">日本語</a> · <a href="docs/readme/ko.md">한국어</a> · <a href="docs/readme/de.md">Deutsch</a> · <a href="docs/readme/fr.md">Français</a> · <a href="docs/readme/es.md">Español</a> · <a href="docs/readme/pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/it.md">Italiano</a> · <a href="docs/readme/ru.md">Русский</a> · <a href="docs/readme/ar.md">العربية</a> · <a href="docs/readme/hi.md">हिन्दी</a> · <a href="docs/readme/id.md">Bahasa Indonesia</a> · <a href="docs/readme/tr.md">Türkçe</a> · <a href="docs/readme/vi.md">Tiếng Việt</a> · <a href="docs/readme/th.md">ไทย</a> · <a href="docs/readme/pl.md">Polski</a> · <a href="docs/readme/nl.md">Nederlands</a>
</p>

<img src="assets/readme/rule.svg" width="420" alt="" />

</div>

## 它是什么

Marl Nest 是一款 Windows 桌面应用。你把常用的大模型接入进来，为它们创建成员——同一个模型也能在不同岗位上扮演不同人物——然后组建团队群组，并指派一名秘书。

- **单人对话**：随时单独找任何一个模型聊，消息可引用回复，引用内容进入模型上下文。
- **团队群组**：不 @ 任何人时全员逐轮发言；@ 某位成员时只由该成员回答；派出的任务进入任务板，由秘书汇总结果。
- **成员与岗位**：内置预设岗位，也支持自定义；每位成员有自己的提示词、记忆与技能。
- **模型接入**：内置 OpenAI、Anthropic、Google Gemini、OpenRouter、DeepSeek、通义千问、智谱 GLM、Moonshot Kimi、豆包 火山方舟、MiniMax、SiliconFlow、xAI Grok 与 Ollama 预设，也支持任意 OpenAI 兼容接口；每个模型可设单价与上下文窗口。
- **附件与技能**：对话框可发送文件、图片与视频；成员可挂载技能包（`SKILL.md` 与参考文件），导入前必须确认风险，技能脚本一律不执行。
- **记忆与主动任务**：成员会记住你交代过的事；定时任务到点主动发消息，创建与启用前提示 Token 消耗。
- **工作台与限额**：Token、费用、延迟、任务量以图表呈现；可设用量上限，剩余 10% 预警确认，接近耗尽直接硬停。
- **悬浮窗**：置顶小窗显示当前用量与剩余，也能选会话、@成员、直接发消息。
- **本地优先**：会话与用量存在本机 SQLite；API Key 经系统安全存储加密，只留在主进程，界面仅显示尾号；支持白天与夜晚双主题，以及 19 种界面语言（含阿拉伯语从右到左）。

> 不需要账号，数据不经过任何中转服务器：模型请求由你的电脑直接发往你配置的供应商。

## 下载与运行

**安装包**：前往 [Releases](../../releases) 下载 Windows 安装包（Windows 10 / 11，x64）。

**从源码运行**（Node.js 20 或更新版本）：

```bash
npm install
npm run dev      # 开发模式
npm run build    # 构建三段产物
npm run dist     # 生成 Windows 安装包
```

其余脚本见 [package.json](package.json)，打包与冒烟步骤见 [docs/SMOKE.md](docs/SMOKE.md)。

## 许可

社区版以 **AGPL-3.0-only** 发布，全文见 [LICENSE](LICENSE)。你可以自由使用、修改与分发；如果修改后通过网络向他人提供服务，须同样按 AGPL 公开对应源码。

企业版是独立的付费功能集，按**商业许可**提供且不开源代码，不影响社区版的完整可用。商业授权、商标使用与其他合作请联系项目维护者。

提交贡献前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 并签署 [CLA.md](CLA.md)。“Marl Nest”名称与图标的使用规则见 [TRADEMARK.md](TRADEMARK.md)，第三方组件许可见 [NOTICE.md](NOTICE.md)。

## 参与贡献

- 在 Issue 中报告问题或提出建议，附上版本号与复现步骤
- Fork 仓库，新建分支修改后提交 Pull Request
- 首次贡献需签署 CLA，流程见 CONTRIBUTING.md
- 提交前运行 `npm run typecheck`、`npm run lint`、`npm run lint:no-emoji`、`npm run i18n:check` 与 `npm test`

<div align="center">

<img src="assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · 多个 AI 模型，一个团队，一份答案。</sub></p>

</div>
