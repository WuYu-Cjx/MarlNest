# NOTICE

Marl Nest
Copyright (C) 2026 Marl Nest

本仓库（社区版）以 GNU Affero General Public License v3.0 的**仅第 3 版**（AGPL-3.0-only）发布，全文见 [LICENSE](LICENSE)。企业版为独立开发的功能集，按单独的商业许可提供，不适用 AGPL-3.0。

## 第三方组件

Marl Nest 运行时分发或链接了下列直接依赖，各自遵循其原始许可。传递依赖的许可随对应软件包一并提供。

| 组件 | 许可 | 用途 |
| --- | --- | --- |
| Electron | MIT | 桌面运行时 |
| React / React DOM | MIT | 界面渲染 |
| better-sqlite3 | MIT | 本地数据存储 |
| i18next / react-i18next | MIT | 多语言 |
| lucide-react | ISC | 图标 |
| Tailwind CSS | MIT | 样式 |
| Radix UI | MIT | 交互组件 |
| Zustand | MIT | 状态管理 |
| TanStack Virtual | MIT | 长列表虚拟化 |
| ECharts | Apache-2.0 | 图表 |
| sharp | Apache-2.0 | 图像处理 |
| Shiki | MIT | 代码高亮 |
| react-markdown / remark-gfm | MIT | Markdown 渲染 |
| react-router-dom | MIT | 路由 |
| clsx / tailwind-merge | MIT | 样式合并 |
| pdf-parse | MIT | PDF 文本提取 |
| mammoth | BSD-2-Clause | DOCX 文本提取 |
| xlsx (SheetJS) | Apache-2.0 | 表格解析 |
| JSZip | MIT 或 GPL-3.0-or-later（本项目按 MIT 使用） | 压缩包读写 |
| ffmpeg-static | GPL-3.0-or-later | 视频探测与抽帧 |

## FFmpeg

Marl Nest 通过 `ffmpeg-static` 随安装包分发未修改的 FFmpeg 可执行文件。该程序以独立进程方式调用，仅用于读取视频时长与分辨率、抽取关键帧。

- 许可证：GNU General Public License v3.0 or later
- 许可全文：[LICENSES/GPL-3.0.txt](LICENSES/GPL-3.0.txt)
- 对应源码：<https://github.com/eugeneware/ffmpeg-static>、<https://ffmpeg.org/>

分发安装包时应随包附带 [LICENSES/GPL-3.0.txt](LICENSES/GPL-3.0.txt)。如需该可执行文件的对应源码或构建脚本，可通过仓库 Issue 索取；本项目的闭源企业版会以书面形式承诺，自最后一次分发起三年内，向任何第三方提供对应源码，收取不超过实际分发成本的费用。

## 企业版

企业版发行包可能包含不同的组件组合。若企业版随附单独的 `NOTICE` 或商业许可协议，以该文件为准。
