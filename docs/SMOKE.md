# Marl Nest 验收与冒烟记录

本文件记录 S70 打包验收，以及各阶段可复现的冒烟步骤。所有命令在项目根目录执行。

## 环境与前置

- Windows 10 x64 / Node 20+ / Electron 33.4.11
- 宿主环境若设置 `ELECTRON_RUN_AS_NODE=1`，直接启动 Electron 会失败；需先 `env -u ELECTRON_RUN_AS_NODE`（PowerShell 中 `Remove-Item Env:ELECTRON_RUN_AS_NODE`）。
- 无 GPU 的机器加 `--no-sandbox --disable-gpu --in-process-gpu`。

## 构建与门禁

```bash
npm install
npm run typecheck        # TS strict，main + renderer 两段
npm run lint             # ESLint（仅 CodeBlock 2 条既存 warning）
npm run lint:no-emoji    # 全仓禁用 emoji
npm run i18n:check       # 19 语言 / 14 命名空间 / 1225 键
npm run format:check
npm test                 # 175 条单测（Electron 内运行）
npm run build            # electron-vite 三段构建
npm run dist             # NSIS x64 安装包
```

## 打包产物

| 项 | 值 |
|---|---|
| 安装包 | `dist/Marl-Nest-Setup-0.1.0.exe` |
| 安装包体积 | 约 136 MB |
| 解压后体积 | 约 544 MB |
| 首启时间（到 CDP page target 可用，隔离 userData，冷启动） | 约 976 ms |
| 架构 | x64 |
| 签名 | 未配置证书，跳过代码签名 |
| asar | 启用；`better-sqlite3` / `ffmpeg-static` 解包到 `app.asar.unpacked` |
| 协议 | `marl://` 已在 NSIS 中注册 |

图标以 `build/logo-source.png` 为唯一源，`npm run icon` 先按圆形遮罩抠掉深色方底（保留探出球体的亮蓝机器人部件），再通过 sharp 生成 `build/icon.ico`（16/32/48/64/128/256）、`build/icon.png`（256，安装程序/任务栏），以及 `src/public/` 下的 `app-icon.png`（512，软件内 logo / BrowserWindow icon / favicon）与 `tray-16.png` / `tray-32.png`（托盘 1x/2x）。Vite 会把 `src/public` 拷到 `out/renderer`，主进程与渲染进程读同一套资源。

## 干净机器全链路冒烟清单

按下列顺序在首次启动的干净 userData 中走查：

1. **启动**：exe 启动后主窗口出现，托盘图标常驻，日志无 ERROR。
2. **接模型**：设置 → 模型 → 新建 OpenAI 兼容供应商 → 填 Key → 测试连接通过；卡片只显示掩码 Key，界面与日志无明文。
3. **单人对话**：新建会话 → 发送消息 → 流式输出 → 暂停 → 断点续跑 → 取消 → 引用回复 → 上下文用量面板展开。
4. **群聊**：建群向导选秘书 + 逐个成员选岗位 → 群内 @ 指定成员 → 三模式（圆桌/编排/@）之一跑通 → 任务板派活 → 统一答案徽标。
5. **限额**：开启日限额 → 拉低阈值触发 90% 预警确认 → 95% 硬停 → 提额恢复。
6. **悬浮窗**：设置页开启 → 独立置顶小窗出现（与主窗口同款四角圆角、无阴影、透明窗体）→ 迷你对话收发 → 关闭主窗（默认退出 / 托盘模式隐藏）行为符合设置。
7. **导入技能**：技能页导入合法 zip → 强制风险弹窗（未勾选时继续按钮禁用）→ 导入后未审核/停用 → 详情只读 → 绑定成员并启用 → 对话中 `use_skill` 加载正文。
8. **主动任务**：任务页新建 daily 任务 → 保存前 tokens 确认 → 到点触发（或手动「立即执行」）→ 目标会话出现「主动消息」徽标 → 用量记 `kind=proactive` → 撤销 AI 创建的任务卡。
9. **清空记录**：设置 → 数据 → 清空聊天记录 → 三范围统计 → 勾选复选框 → 导出备份 → 确认删除 → 用量默认保留。

## 已自动验证的 CDP 冒烟

CDP 冒烟统一使用隔离 userData + 真实构建产物，通过 `Runtime.evaluate` 断言 DOM `data-*` 与 bridge 状态。历次阶段结果：

- A/B/C：路由、主题/字号持久化、语言热切换、快捷键、关于页、浏览器识别（45/45）。
- D：供应商/模型 CRUD、Key 掩码、测试连接成功与失败（25/25）。
- E–J：单人对话三态、附件管线、组织团队、秘书调度、工作台 KPI 与限额。
- K：悬浮窗独立进程目标、窄桥隔离、迷你页与主窗共享消息、关闭行为（18/18）。
- L：技能卡片、导入门禁、详情、绑定/启用（7/7）。
- M：桥暴露、任务页、新建、token 确认弹窗、开关、列表持久化、runNow 落主动消息、重载、删除（13/13）。
- N：数据清理范围解析、预览统计、模型范围级联、用量保留、进行中会话跳过、确认门禁（单测 5 条）。

## 已知限制

- **翻译质量**：19 套语言包结构与占位符完全一致，`i18n:check` 全绿。受免费翻译 API 当日配额限制，17 套新增语言中仅 `zh-TW` 全量、`ja` 部分经机器翻译，其余以英文文案兜底（界面不出现 key 名，占位符正确）。接入正式翻译服务后可用 `scripts/gen-locales.mjs` 重跑补全，缓存位于 `.locale-cache/`。
- **真实模型**：本机无第三方 API Key，模型调用链路通过 mock / 失败分支验证消息落库与记账，未接线真实供应商。
- **干净虚拟机**：本环境未准备独立 Windows 虚拟机；全链路按上述清单在当前机器隔离 userData 下验证，未做虚拟机级安装实测。
- **代码签名**：无证书，安装包未签名，首次运行可能触发 SmartScreen 提示。
