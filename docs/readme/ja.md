<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Marl Nest のアプリアイコン" />

<h1>Marl Nest</h1>

<p><strong>複数の AI モデルを、ひとつのチームに。答えはひとつ。</strong></p>

<p>いつものモデルをひとつのグループチャットへ。役割と名前を与えれば同僚のように協力し、最後は秘書がひとつの答えにまとめます。データとキーはあなたの PC に残ります。</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="ライセンス：AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="データ：ローカル優先" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="プラットフォーム：Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="ランタイム：Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="UI 言語：19 言語、右から左を含む" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <strong>日本語</strong> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Marl Nest とは

Marl Nest は Windows 向けのデスクトップアプリです。いつも使うモデルを接続してメンバーを作り（同じモデルが複数の役割で別の人物を演じることもできます）、チームルームを組んで秘書を一人指名します。

- **個別チャット**：いつでも好きなモデルと一対一で話せます。メッセージを引用して返信でき、引用内容はモデルのコンテキストに入ります。
- **チームルーム**：@ を付けなければ全員が順番に発言し、@ したメンバーだけが答えます。任せた作業はタスクボードに載り、秘書が結果をまとめます。
- **メンバーと役割**：既定の役割に加えてカスタムも可能。メンバーごとにプロンプト、記憶、スキルを持ちます。
- **モデル接続**：OpenAI、Anthropic、Google Gemini、OpenRouter、DeepSeek、Qwen、Zhipu GLM、Moonshot Kimi、Doubao（Volcengine Ark）、MiniMax、SiliconFlow、xAI Grok、Ollama のプリセットと、任意の OpenAI 互換エンドポイント。モデルごとに単価とコンテキストウィンドウを設定できます。
- **添付とスキル**：ファイル、画像、動画をどの会話からでも送信可能。メンバーにスキルパック（`SKILL.md` と参照ファイル）を割り当てられます。スキルの取り込み前にはリスク確認が必須で、スクリプトは一切実行しません。
- **記憶と定時タスク**：メンバーは伝えたことを覚えます。定時タスクは指定の会話に時間どおり投稿し、作成・有効化の前にトークン消費を通知します。
- **ダッシュボードと上限**：トークン、コスト、レイテンシ、タスク量をグラフで表示。使用量の上限を設けられ、残り 10% で確認を求め、上限に近づくと強制停止します。
- **フローティングウィンドウ**：常に最前面の小窓で現在の使用量と残量を表示。会話の選択、@ メンション、メッセージ送信もそのまま行えます。
- **ローカル優先**：会話と使用量はローカルの SQLite に保存。API キーは OS の安全な保存領域で暗号化し、メインプロセスだけに置き、画面には末尾数文字だけを表示します。ライト／ダークの 2 テーマ、右から左に書くアラビア語を含む 19 の UI 言語に対応。

> アカウント不要、中継サーバーもなし。モデルへのリクエストはあなたの PC から設定したプロバイダーへ直接送られます。

## ダウンロードと実行

**インストーラー**：[Releases](../../releases) から Windows 用インストーラー（Windows 10 / 11、x64）を入手してください。

**ソースから実行**（Node.js 20 以降）：

```bash
npm install
npm run dev      # 開発モード
npm run build    # main / preload / renderer をビルド
npm run dist     # Windows インストーラーを生成
```

その他のスクリプトは [package.json](../../package.json)、パッケージングと確認手順は [docs/SMOKE.md](../SMOKE.md) を参照してください。

## ライセンス

コミュニティ版は **AGPL-3.0-only** で公開しています。全文は [LICENSE](../../LICENSE) を参照してください。使用、改変、再配布は自由ですが、改変後にネットワーク経由で他者へ提供する場合は、対応するソースコードも AGPL に従って公開する必要があります。

エンタープライズ版は別個の有料機能セットで、**商用ライセンス**によりソース非公開で提供されます。コミュニティ版の内容には影響しません。

商用ライセンス、商標の使用、その他の提携についてはメンテナーまでご連絡ください。

貢献する前に [CONTRIBUTING.md](../../CONTRIBUTING.md) を読み、[CLA.md](../../CLA.md) に署名してください。Marl Nest の名称とアイコンの扱いは [TRADEMARK.md](../../TRADEMARK.md)、サードパーティコンポーネントは [NOTICE.md](../../NOTICE.md) に記載しています。

## コントリビュート

- Issue で不具合や提案を報告する（バージョンと再現手順を添えて）
- リポジトリを Fork し、ブランチで変更して Pull Request を送る
- 初回の貢献では CLA への署名が必要です（手順は CONTRIBUTING.md）
- 提出前に `npm run typecheck`、`npm run lint`、`npm run lint:no-emoji`、`npm run i18n:check`、`npm test` を実行する

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · 複数の AI モデルを、ひとつのチームに。答えはひとつ。</sub></p>

</div>
