# BE-1 の Worker 連携

[BE-1（#17）](https://github.com/10192006haruto/KITCONNECT/issues/17) のうち、GAS は新着の選別、`Ideas` への記録、スレッド・案内・告知の順序、再実行時の重複防止を担当する。既存の開発 Worker の `GET /internal/discord/idea-messages` で取得と記録を試す場合は `recordIdeaPosts()` を使う。

## Worker に追加する API

`checkIdeaPosts()` は `POST /internal/discord` に JSON を送る。Worker は `Authorization: Bearer <GAS_TO_WORKER_SECRET>` を、既存の GAS → Worker 用シークレットで検証する。Discord へは Worker に登録済みの `DISCORD_BOT_TOKEN` を使う。

スレッド作成時のリクエスト例

```json
{
  "method": "POST",
  "path": "/channels/100000000000000001/messages/100000000000000002/threads",
  "payload": { "name": "ラズパイ体験会" }
}
```

| JSON 内の `method` | JSON 内の `path` | GAS での用途 |
| --- | --- | --- |
| `GET` | `/users/@me` | Bot の `id` を取得し、既存の案内・告知の投稿者を確認する |
| `GET` | `/channels/{channelId}/messages?limit=100` と任意の `&before={messageId}` | アイデア投稿先からの新着取得と、議論用スレッド・設定済み告知先での既存メッセージ検索 |
| `POST` | `/channels/{channelId}/messages/{messageId}/threads` | 元投稿からスレッドを作成する。`payload.name` にタイトルが入る |
| `GET` | `/channels/{messageId}` | 作成済みのスレッドを取得し、`parent_id` が元チャンネルと一致するか確認する |
| `POST` | `/channels/{channelId}/messages` | 議論用スレッドに初回案内を投稿し、`Settings.announcement_channel_id` のチャンネルに「気になる」付き告知を投稿する。GAS が指定した `allowed_mentions`、`components`、`nonce`、`enforce_nonce` を引き継ぐ |

告知先をチャンネルIDで制限する場合は、Worker側の許可対象に `Settings.announcement_channel_id` と同じIDを含める。告知のボタン識別子は Discord Interactions 連携に合わせて `interest:<元投稿ID>` を使う。

Worker が Discord の応答を受け取った場合は、外側を HTTP `200` にし、Discord の HTTP ステータスを JSON 内の `status` に入れる。`data` は成功時の Discord 応答、`code` は Discord のエラーコード、`ray` は Discord 側の `cf-ray`。該当する値がない項目は `null` を返す。Worker の認証に失敗した場合は外側を HTTP `401`、Discord に接続できなかった場合は HTTP `502` にする。

```json
{
  "status": 201,
  "data": { "id": "100000000000000002" },
  "code": null,
  "ray": null
}
```

Discord が既存スレッドを示す `160004` を返した場合は、エラーコードを保持する。GAS は元投稿IDでスレッドを取得し、親チャンネルを確認して続ける。 [Discord のスレッド作成 API](https://docs.discord.com/developers/resources/channel#start-thread-from-message) · [Discord のエラーコード](https://docs.discord.com/developers/topics/opcodes-and-status-codes#json-json-error-codes)

## 動作確認

```bash
cd backend/gas
npm test
```

GAS のテストは Worker を模擬し、元投稿IDでの作成、失敗した後の再開、重複防止を検証する。API 公開後は開発 Discord で通常投稿を1件作り、`checkIdeaPosts()` を2回実行する。スレッド、初回案内、告知が各1件で、対応する ID が `Ideas` に記録されていれば完了。 [GAS の設定手順](setup.md#アイデア投稿の登録スレッド作成告知を確認する)

`/internal/discord` の契約テストは Worker の API 実装と同じPRに含める。元のテストを取り込むときは、Worker の作業ブランチで次のコマンドを実行する。

```bash
git show --format= 59e21c5c9bb9d975e1118bf0e5922dfdd507b431 -- \
  backend/workers/test/discord.spec.ts | git apply
```
