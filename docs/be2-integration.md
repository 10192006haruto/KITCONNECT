# BE-2（#18）の連携と確認

アイデア投稿チャンネルに元投稿への返信として「気になる」ボタンを付ける。識別子は `interest:<元投稿ID>`。BE-1のチャンネル告知はMVP対象外。

## 通信と設定

- `backend/gas/src/interactionReceiver.js` の `doPost` は #23 の署名付きPOSTを検証し、`interest` を `joinIdeaThread_` に渡す。
- `backend/workers/src/discord-proxy.ts` は `POST /internal/discord` を受け、メンバー確認の `GET /guilds/{guild_id}/members/{user_id}` と参加の `PUT /channels/{thread_id}/thread-members/{user_id}` をDiscordに転送する。
- GASの `INTERNAL_SHARED_SECRET` とWorkersの同名のシークレットを揃える。GASからWorkersへの認証には別の共有シークレットを使う。GASでは `GAS_TO_WORKER_SECRET`、Wranglerの設定では `WORKER_GAS_SHARED_SECRET` に同じ値を設定する。既存Workerにも `GAS_TO_WORKER_SECRET` がある場合は同じ値に揃える。
- Workersの `GAS_WEB_APP_URL` を共有開発GASのWebアプリの `/exec` URLに設定する。`INTERACTIONS_TEST_MODE=false` で `interest` の業務処理が有効になる。
- GASからのJSON応答には `success`、`code`、`message`、成功時の `thread_url` が含まれる。Workersは `message` を操作者だけの応答に反映する。

## 確認手順

1. 開発GASと開発Workerに対応コードを反映する。
2. 開発Discordにアイデアを新規投稿してスレッドと初回案内を作成する。以前に送信した初回案内のボタンは自動更新されない。
3. 別のサーバーメンバーがアイデア投稿チャンネルの「気になる」を押し、本人宛ての返信とメンバー追加を確認する。
4. 押し直し、複数アイデア、対象外のサーバー、存在しないスレッドで動作を確認する。
