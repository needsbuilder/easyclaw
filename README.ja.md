<p align="center">
  <img src="resources/icon.png" width="120" alt="EasyClaw Logo">
</p>

<h1 align="center">EasyClaw</h1>

<p align="center">
  <strong>ターミナルコマンドなしでOpenClaw AIエージェントをインストール</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh.md">中文</a>
</p>

<p align="center">
  <a href="https://github.com/needsbuilder/easyclaw/releases/latest"><img src="https://img.shields.io/github/v/release/needsbuilder/easyclaw?color=f97316&style=flat-square" alt="Release"></a>
  <a href="https://github.com/needsbuilder/easyclaw/releases"><img src="https://img.shields.io/github/downloads/needsbuilder/easyclaw/total?color=34d399&style=flat-square" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-blue?style=flat-square" alt="Platform">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-8b5cf6?style=flat-square" alt="License"></a>
</p>

<p align="center">
  <a href="https://easyclaw.kr">ウェブサイト</a> · <a href="https://github.com/needsbuilder/easyclaw/releases/latest">ダウンロード</a> · <a href="https://github.com/openclaw/openclaw">OpenClaw</a>
</p>

---

<p align="center">
  <img src="docs/screenshots/welcome.png" width="270" alt="ようこそ">
  &nbsp;&nbsp;
  <img src="docs/screenshots/env-check.png" width="270" alt="環境チェック">
  &nbsp;&nbsp;
  <img src="docs/screenshots/done.png" width="270" alt="完了">
</p>

## EasyClawとは？

EasyClawは、[OpenClaw](https://github.com/openclaw/openclaw) AIエージェントを**ターミナル操作なしで**セットアップできるデスクトップインストーラーです。

**ダウンロード → 実行 → APIキー入力** — たった3ステップで完了。

> **注記**: EasyClawは非公式のインストーラーです。OpenClawプロジェクトとの提携関係はなく、同プロジェクトの公認や保証を受けたものでもありません。出典とライセンス表示は[NOTICE](NOTICE)をご覧ください。

## 主な機能

- **ターミナル操作不要** - WSL、Node.js、OpenClawを自動検出・インストール（WindowsではWSLのセットアップ中に再起動が必要です。再起動後にEasyClawを開き直すと、WSLのステップから続行します）
- **複数のAIプロバイダー** — Anthropic、Google Gemini、OpenAI、MiniMax、GLMに対応
- **Telegram連携** — Telegramボットを通じてどこからでもAIエージェントを利用
- **クロスプラットフォーム** — macOS（Intel + Apple Silicon）/ Windows対応
- **Kling AI MCP プリセット** — Global（`https://kling.ai/mcp/plugin`）および中国本土（`https://klingai.com/mcp/plugin`）向けリモート MCP をワンクリック設定（Kling 4.5 Preview `kling-video-v4_5_preview`、`draft_to_final_video`、Image 4.0、Audio 1.0 対応・[セットアップガイド](docs/kling-mcp.md)）

## ダウンロード

| OS      | ファイル | リンク                                                                                                |
| ------- | -------- | ----------------------------------------------------------------------------------------------------- |
| macOS   | `.dmg`   | [ダウンロード](https://github.com/needsbuilder/easyclaw/releases/latest/download/easy-claw.dmg)       |
| Windows | `.exe`   | [ダウンロード](https://github.com/needsbuilder/easyclaw/releases/latest/download/easy-claw-setup.exe) |

[easyclaw.kr](https://easyclaw.kr)からもOSに合わせたファイルを自動選択できます。

## Windowsセキュリティに関するお知らせ

現在、Windowsコード署名証明書の取得手続きを進めています。インストール時にセキュリティ警告が表示される場合があります。

> - [VirusTotalスキャン結果](https://www.virustotal.com/gui/url/800de679ba1d63c29023776989a531d27c4510666a320ae3b440c7785b2ab149) — 94のウイルス対策エンジンで検出0件
> - 完全オープンソース — 誰でもコードを確認可能
> - GitHub Actions CI/CDでビルド — ビルドプロセスが透明に公開

<details>
<summary><b>「WindowsによってPCが保護されました」と表示された場合</b></summary>

1. **「詳細情報」** をクリック
2. **「実行」** をクリック

</details>

## 技術スタック

| 領域           | 技術                                                    |
| -------------- | ------------------------------------------------------- |
| フレームワーク | Electron + electron-vite                                |
| フロントエンド | React 19 + Tailwind CSS 4                               |
| 言語           | TypeScript                                              |
| ビルド/CI      | electron-builder + GitHub Actions                       |
| コード署名     | Apple Notarization (macOS) / SignPath (Windows, 準備中) |

## 開発

```bash
npm install    # 依存関係のインストール
npm run dev    # 開発モード (electron-vite dev)
npm run build  # 型チェック + ビルド
npm run lint   # ESLint
npm run format # Prettier
```

プラットフォーム別パッケージング：

```bash
npm run build:mac-local  # macOS ローカルビルド
npm run build:win-local  # Windows ローカルビルド
```

## コントリビュート

コントリビュートを歓迎します！ [CONTRIBUTING.md](CONTRIBUTING.md)をご参照ください。

## クレジット

- EasyClawがインストールする[OpenClaw](https://github.com/openclaw/openclaw)は、[openclaw](https://github.com/openclaw)チームが開発している別個のオープンソースプロジェクトです（MITライセンス）。EasyClawはOpenClawチームが開発したものではありません。
- EasyClawのマスコットは、OpenClawのマスコット画像（MITライセンスの[openclaw/openclaw](https://github.com/openclaw/openclaw)リポジトリにある[`ui/public/favicon.svg`](https://github.com/openclaw/openclaw/blob/02576615cb4c1382abf1d0aee10ed10f1f676e78/ui/public/favicon.svg)）を改変したものです。出典とライセンス全文は[NOTICE](NOTICE)に記載しています。

## ライセンス

[MIT](LICENSE)
