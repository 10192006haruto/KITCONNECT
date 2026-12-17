# KITCONNECT

## 概要

KITCONNECTは、Discord上でKITHUBの活動に関するアイデアを気軽に共有し、フィードバックから企画の立ち上げにつなげるプロダクトです。

## MVPの主要機能

- アイデア投稿
- 議論用スレッドの自動作成
- フィードバックと回答状況の管理
- 未回答者への定期リマインド
- 全員回答完了通知
- 企画スレッドの自動作成

## 技術スタック

| 項目 | 採用技術 |
|---|---|
| ユーザーインターフェース | Discord |
| バックエンド | Google Apps Script |
| HTTP受信基盤 | Cloudflare Workers |
| データベース | Googleスプレッドシート |
| 外部API | Discord REST API v10 |
| 開発言語 | JavaScript / TypeScript |
| 開発ツール | clasp / Wrangler |
| バージョン管理 | Git / GitHub |
| Workersのテスト | Vitest |

## ディレクトリ構成

- `backend/gas/`：GASの実行コード・開発環境
- `backend/workers/`：Cloudflare Workersの実行コード・開発環境
- `docs/`：仕様書・開発手順・運用手順
- `.github/`：GitHub Actionsなどの開発管理設定
- `frontend/`：旧MVPのフロントエンド

## 開発環境のセットアップ

詳細は [開発環境構築手順](docs/setup.md) を参照してください。

## 開発方針

- 開発環境と本番環境を分離する
- Discordの既存機能を最大限活用する
- 認証情報や秘密情報をGitHubにコミットしない
- 必要最小限の権限を付与する
- 実装・テストはIssue単位で管理する

## その他

旧MVPのNext.js構成および既存のバックエンド開発基盤は、開発履歴と構成移行のために一時的に保持しています。
