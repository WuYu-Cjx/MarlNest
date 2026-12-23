# 参与贡献

Marl Nest 欢迎问题报告、文档修正、翻译补充与代码贡献。动手前请先读本页，能省掉一半来回。

## 开发环境

- Windows 10 / 11 x64
- Node.js 20 或更新版本、npm
- 首次安装需要网络下载 Electron 运行时

```bash
npm install
npm run dev        # 开发模式
```

提交前请跑通门禁：

```bash
npm run typecheck      # TypeScript 严格检查（主进程 + 渲染进程）
npm run lint           # ESLint
npm run lint:no-emoji  # 全仓禁用 emoji 与装饰性符号
npm run i18n:check     # 19 种语言、14 个命名空间、键与占位符一致
npm run format:check   # Prettier
npm test               # 单元测试（在 Electron 内运行）
```

## 代码约定

- TypeScript 严格模式。界面文案一律走 i18n key，不写死字符串。
- 全软件禁用 emoji 与装饰性 dingbat；图标统一用 `lucide-react`，`stroke-width` 1.5，尺寸 16 / 20 / 24。
- 颜色、圆角、间距只用 `src/styles/index.css` 里的语义 token，不直接写色值。
- API Key 与数据库只留在主进程；渲染进程通过 preload 暴露的桥调用，不直接碰 Node API。
- 新增或修改语言：在 `src/i18n/locales/<code>/` 补齐 14 个命名空间，在 `src/i18n/locales.ts` 登记，再跑 `npm run i18n:check`。
- 提交信息用祈使句，说明"改了什么、为什么"。

## 提交 Pull Request

1. 先开 Issue 对齐问题与方案，较大的改动尤其如此。
2. Fork 后从主分支建分支开发，一个 PR 只做一件事。
3. 签署 CLA：首次 PR 时按机器人提示在评论中确认，条款见 [CLA.md](CLA.md)。
4. 确保门禁通过，并在描述中写明验证方式。
5. 标题与描述中英文均可。

## 不接受的内容

- 带 emoji 的界面文案或示例数据。
- 把企业版代码、商业授权密钥或内部计划提交到公开仓库。
- 未注明许可的新依赖；新增依赖请在 PR 中写明名称、用途与许可。
- 与改动无关的大面积格式化或重排。

## 报告问题

- 安全问题：请走仓库的私密漏洞报告（Security Advisories），不要公开提交 Issue。
- 普通问题：在 Issue 中附上版本号、Windows 版本、复现步骤，以及日志（可在"关于"页打开日志目录）。
