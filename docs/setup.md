# KITCONNECT 開発環境構築手順

## 1. 前提条件

- Git
- Node.js
- npm
- Googleアカウント
- Cloudflareアカウント

初回構築時の動作確認環境：

| ツール | バージョン |
|---|---|
| Node.js | 26.12.1 |
| npm | 11.20.0 |
| clasp | 3.4.1 |
| Wrangler | 4.175.0 |
| Vitest | 5.0.5 |

## 2. リポジトリの取得

```bash
git clone git@github.com:10192006haruto/KITCONNECT.git
cd KITCONNECT
git switch develop
```

## 3. GAS開発環境の構築

```bash
cd backend/gas
npm ci
npx clasp --version
```

開発用GoogleアカウントでGoogle Apps Script APIを有効化する。

```bash
npx clasp login
```

開発チームが指定するGASプロジェクトに接続するため、それぞれの環境に `.clasp.json` を設定する。

設定例：

```json
{
  "scriptId": "YOUR_DEV_SCRIPT_ID",
  "rootDir": "./src"
}
```

実際のScript IDは開発チーム内で確認し、公開リポジトリには記載しない。

アップロード対象と接続先を確認してから、開発用GASプロジェクトへ反映する。

```bash
npx clasp show-file-status
npx clasp push
npx clasp open-script
```

GASエディタ上で `healthCheck` を実行し、ログに以下が出力されることを確認する。

```text
KITCONNECT GAS is running!
```

### アイデア投稿をスプレッドシートに記録する

開発用GASの「プロジェクトの設定 → スクリプト プロパティ」に以下を設定する。

| プロパティ | 値 |
| --- | --- |
| `DISCORD_BOT_TOKEN` | 開発用Botのトークン |
| `DISCORD_IDEA_CHANNEL_ID` | `#これやりたい！` のチャンネルID |
| `SPREADSHEET_ID` | `Settings` と `Ideas` が入った開発用スプレッドシートのID |

スプレッドシートの列は [データベース仕様](database.md) に沿って用意する。`Settings` の `guide_message_id` に案内投稿のIDを書式なしテキストで入力する。`last_idea_message_id` が空欄か未登録の場合、案内投稿より後を取得する。取得位置は記録が終わるとGASが更新する。

「ラズパイ触ってみたい！」などの通常投稿と、Botの投稿や返信を開発チャンネルに混ぜる。GASエディタで `checkIdeaPosts` を実行し、対象の投稿だけが `Ideas` に追加されることを確認する。新規行には `idea_id`、`author_id`、`status`（`OPEN`）、`created_at` が入る。同じ状態で再実行し、行が増えなければ確認完了。

## 4. Cloudflare Workers開発環境の構築

リポジトリのルートから実行する。

```bash
cd backend/workers
npm ci
npx wrangler --version
npm run dev
```

別のターミナルでHTTP接続を確認する。

```bash
curl -i http://localhost:8787
```

## 5. 型チェック・テスト

`backend/workers/` で実行する。

```bash
npx tsc --noEmit
npm test -- --run
```

## 6. 開発環境へのデプロイ

Cloudflareの開発用アカウントで認証する。

```bash
npx wrangler login
npx wrangler whoami
```

デプロイ先が開発用Workerであることを確認する。

```bash
npx wrangler deploy --dry-run
npm run deploy
```

デプロイされたURLへHTTPリクエストを送信し、正常な応答を確認する。

## 7. セキュリティ上の注意事項

以下のファイル・情報をGitHubへコミットしないこと。

- `.clasp.json`
- `.clasprc.json`
- `.dev.vars`
- `.env`
- OAuth認証情報
- Discord Botトークン
- APIトークン
- サービス間認証の秘密情報

本番環境へのデプロイは、チーム内で合意してから行う。

## 8. 既知の運用課題

- Node.jsの共通バージョン方針を今後確定する。
- claspの既定OAuthクライアントの廃止予定に備えて認証方式を検討する。
- 旧Next.js構成および既存CIの整理は別途行う。
