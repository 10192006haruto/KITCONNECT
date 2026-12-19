# BE-2（#18）の連携と確認

アイデア投稿チャンネルに元投稿への返信として「気になる」ボタンを付ける。識別子は `interest:<元投稿ID>`。BE-1のチャンネル告知はMVP対象外。

## 通信と設定

- `backend/gas/src/interactionReceiver.js` の `doPost` は #23 の署名付きPOSTを検証し、`interest` を `joinIdeaThread_` に渡す。
- `backend/workers/src/discord-proxy.ts` は `POST /internal/discord` を受け、メンバー確認の `GET /guilds/{guild_id}/members/{user_id}` と参加の `PUT /channels/{thread_id}/thread-members/{user_id}` を認可条件を満たす場合に限りDiscordに転送する。
- GASの `INTERNAL_SHARED_SECRET` とWorkersの同名のシークレットを揃える。GASからWorkersへの認証には別の共有シークレットを使う。GASとWorkersの両方で `GAS_TO_WORKER_SECRET` に同じ値を設定する。旧設定名 `WORKER_GAS_SHARED_SECRET` は正規の設定が未設定または空の場合の互換用とする。詳細は [Secrets管理仕様書](secrets.md) を参照する。
- Workersの `GAS_WEB_APP_URL` を共有開発GASのWebアプリの `/exec` URLに設定する。`INTERACTIONS_TEST_MODE=false` で `interest` の業務処理が有効になる。
- GASからのJSON応答には `success`、`code`、`message`、成功時の `thread_url` が含まれる。Workersは操作者だけに結果を通知する。参加成功時は `thread_url` が対象アイデアとサーバーに一致する場合、はぶぽむの歓迎メッセージと議論用スレッドに直接移動するリンクボタンを返す。旧バージョンのGASがURLを返さない場合は従来の `message` を表示する。

## Worker側の認可（INF-5）

- メンバー情報の取得は設定されたサーバーに限定する。
- メンバー追加は許可されたアイデア投稿チャンネル配下の
  Bot所有の公開議論スレッドに限定する。
- 役員確認スレッドや企画スレッドへのメンバー追加は拒否する。
- GAS側の対象アイデア・ユーザー・サーバーの検証は維持する。
- 認可用情報を取得できない場合は参加処理を実行しない。

詳細は[Discord権限仕様書](discord-permissions.md)を参照する。

## 確認手順

1. 開発GASと開発Workerに対応コードを反映する。
2. 開発Discordにアイデアを新規投稿してスレッドと初回案内を作成する。以前に送信した初回案内のボタンは自動更新されない。
3. 別のサーバーメンバーがアイデア投稿チャンネルの「気になる」を押し、本人宛ての返信とメンバー追加を確認する。
4. 押し直し、複数アイデア、対象外のサーバー、存在しないスレッドで動作を確認する。
