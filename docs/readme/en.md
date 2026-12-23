<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Marl Nest app icon" />

<h1>Marl Nest</h1>

<p><strong>Multiple AI models. One team. One answer.</strong></p>

<p>Put your models in one group chat: give each a role and a name, let them split the work like colleagues, and have a secretary turn it into one answer. Data and keys stay on your computer.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="License: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Data: local-first" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Platform: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Runtime: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="UI languages: 19, including right-to-left" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <strong>English</strong> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## What it is

Marl Nest is a Windows desktop app. Connect the models you already use, create members for them — one model can play several people on different roles — then form team groups and appoint a secretary.

- **Direct chat**: talk to any single model at any time; quote a message to reply, and the quoted text goes into the model's context.
- **Team groups**: without an @ mention every member speaks in turns; @ a member and only that member answers; tasks you hand out go to the task board and the secretary summarises the result.
- **Members and roles**: built-in role presets plus custom roles; each member has its own prompt, memory and skills.
- **Model access**: presets for OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok and Ollama, plus any OpenAI-compatible endpoint; set a price and context window per model.
- **Attachments and skills**: send files, images and videos in any conversation; members can mount skill packs (`SKILL.md` plus reference files). Importing a skill requires a risk confirmation, and scripts never run.
- **Memory and scheduled tasks**: members remember what you told them; a scheduled task posts to the chosen conversation on time and warns about token spend before it is created or enabled.
- **Dashboard and limits**: tokens, cost, latency and task volume as charts; set usage caps with a confirmation at 10% remaining and a hard stop as you approach the cap.
- **Floating window**: an always-on-top mini window shows current usage and headroom, and lets you pick a conversation, @ a member and send a message.
- **Local-first**: conversations and usage live in a local SQLite file; API keys are encrypted with the system secure storage, kept in the main process only, and shown masked by their last characters; light and dark themes, and 19 UI languages including right-to-left Arabic.

> No account, no relay server: model requests go straight from your computer to the provider you configured.

## Download and run

**Installer**: get the Windows installer (Windows 10 / 11, x64) from [Releases](../../releases).

**From source** (Node.js 20 or newer):

```bash
npm install
npm run dev      # development
npm run build    # build main, preload and renderer
npm run dist     # build the Windows installer
```

Other scripts are listed in [package.json](../../package.json); packaging and smoke steps are in [docs/SMOKE.md](../SMOKE.md).

## License

The Community Edition is released under **AGPL-3.0-only**; the full text is in [LICENSE](../../LICENSE). You may use, modify and redistribute it freely; if you modify it and offer it to others over a network, you must publish the corresponding source under the AGPL as well.

The Enterprise Edition is a separate paid feature set offered under a **commercial license** with no source release. It does not change what the Community Edition includes.

Questions about commercial licensing, trademark use or partnerships go to the maintainers.

Before contributing, read [CONTRIBUTING.md](../../CONTRIBUTING.md) and sign [CLA.md](../../CLA.md). Use of the Marl Nest name and icon is covered by [TRADEMARK.md](../../TRADEMARK.md); third-party components by [NOTICE.md](../../NOTICE.md).

## Contributing

- Report issues or ideas in an Issue, with the app version and steps to reproduce
- Fork the repository, work on a branch and open a Pull Request
- First-time contributors sign the CLA; the flow is in CONTRIBUTING.md
- Before submitting, run `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` and `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Multiple AI models. One team. One answer.</sub></p>

</div>
