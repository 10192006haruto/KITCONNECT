# BE-1 の Worker 連携

[BE-1（#17）](https://github.com/10192006haruto/KITCONNECT/issues/17) のうち、GAS は新着の選別、`Ideas` への記録、議論用スレッドと初回案内の作成、再実行時の重複防止を担当する。既存の開発 Worker の `GET /internal/discord/idea-messages` で取得と記録を試す場合は `recordIdeaPosts()` を使う。

## Worker に追加する API

`checkIdeaPosts()` は `POST /internal/discord` に JSON を送る。Worker は `Authorization: Bearer <GAS_TO_WORKER_SECRET>` を、既存の GAS → Worker 用シークレットで検証する。Discord へは Worker に登録済みの `DISCORD_BOT_TOKEN` を使う。

INF-5以降、Workerは認証に加えて、
対象サーバー・チャンネル・操作・ペイロードを検証する。
詳細は[WorkersによるDiscord API認可](discord-permissions.md#84-workersによるdiscord-api認可inf-5)を参照する。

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
| `GET` | `/users/@me` | Bot の `id` を取得し、既存の初回案内の投稿者を確認する |
| `GET` | `/channels/{channelId}/messages?limit=100` と任意の `&before={messageId}` | アイデア投稿先からの新着取得と、議論用スレッドでの既存の初回案内の検索 |
| `POST` | `/channels/{channelId}/messages/{messageId}/threads` | 元投稿からスレッドを作成する。`payload.name` にタイトルが入る |
| `GET` | `/channels/{messageId}` | 作成済みのスレッドを取得し、`parent_id` が元チャンネルと一致するか確認する |
| `POST` | `/channels/{channelId}/messages` | 議論用スレッドに初回案内を投稿する。用途別に `allowed_mentions`、`components`、`message_reference`、`nonce`、`enforce_nonce` などを検証し、許可されたペイロードのみ転送する。参加ボタンは元投稿チャンネルへの返信に配置する |

汎用プロキシが許可された操作のDiscord応答を受け取った場合は、外側を HTTP `200` にし、Discord の HTTP ステータスを JSON 内の `status` に入れる。`data` は成功時の Discord 応答、`code` は Discord のエラーコード、`ray` は Discord 側の `cf-ray`。該当する値がない項目は `null` を返す。Worker の認証に失敗した場合は外側を HTTP `401`、Discord に接続できなかった場合は HTTP `502` にする。

認可違反は外側のHTTP `403`、不正なリクエストは `400`、
必須設定の不備は `503` とする。
チャンネル情報取得時のDiscord側の4xx・5xx応答は
既存のエラー伝達形式を維持し、`data` を `null` とする。
認可用情報の取得に失敗した場合、後続操作は実行しない。
認可用情報取得時の想定外の2xx・3xx応答はHTTP `502` とする。

```json
{
  "status": 201,
  "data": { "id": "100000000000000002" },
  "code": null,
  "ray": null
}
```

Discord が既存スレッドを示す `160004` を返した場合は、エラーコードを保持する。GAS は元投稿IDでスレッドを取得し、親チャンネルを確認して続ける。Worker側でも所属サーバー・親チャンネル・公開スレッド種別・Bot所有者を検証する。 [Discord のスレッド作成 API](https://docs.discord.com/developers/resources/channel#start-thread-from-message) · [Discord のエラーコード](https://docs.discord.com/developers/topics/opcodes-and-status-codes#json-json-error-codes)

## 動作確認

```bash
cd backend/gas
npm test
```

GAS のテストは Worker を模擬し、元投稿IDでの作成、失敗した後の再開、重複防止を検証する。API 公開後は開発 Discord で通常投稿を1件作り、`checkIdeaPosts()` を2回実行する。スレッドと初回案内が各1件で、対応する ID が `Ideas` に記録されていれば完了。 [GAS の設定手順](setup.md#アイデア投稿の登録スレッド作成初回案内を確認する)

### 過去の契約テスト取り込み手順

以下はBE-1実装時の作業記録である。
現行ブランチには契約テストが含まれているため、
通常のセットアップやINF-5の検証時に
以下のgit applyを再実行する必要はない。

`/internal/discord` の契約テストは Worker の API 実装と同じPRに含める。元のテストを取り込むときは、Worker の作業ブランチで次のコマンドを実行する。

```bash
git show --format= 59e21c5c9bb9d975e1118bf0e5922dfdd507b431 -- \
  backend/workers/test/discord.spec.ts | git apply
```
