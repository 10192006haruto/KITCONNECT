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

### 既存のWorkerでアイデア投稿を記録する

開発用Workerが `/internal/discord/idea-messages` を公開している場合は、GASエディタから `recordIdeaPosts` を実行する。同じGASプロジェクトに `recordIdeaPosts.js`、`checkIdeaPosts.js`、`ideaPostStore.js`、`ideaPostDiscord.js`、`discordWorker.js` を反映する。

GASのスクリプト プロパティは `DISCORD_WORKER_BASE_URL`、`GAS_TO_WORKER_SECRET`、`SPREADSHEET_ID` を使う。取得対象はWorker側で設定済みのチャンネル。対象投稿を `Ideas` に記録し、再実行時は元投稿IDで重複を判定する。取得位置の更新はスレッド作成と案内まで完了する `checkIdeaPosts` が行う。

### アイデア投稿の登録・スレッド作成・初回案内を確認する

実行する関数は `checkIdeaPosts`。GASエディタへ手動で反映する場合は、`checkIdeaPosts.js`、`ideaPostStore.js`、`ideaPostDiscord.js`、`ideaPostDiscussion.js`、`officerDiscussion.js`、`venueDecision.js`、`projectPublication.js`、`interactionReceiver.js`、`discordWorker.js` を同じGASプロジェクトに入れる。GASは開発用Workerを通じてDiscord APIを利用する。 [Worker連携仕様](be1-worker-handoff.md)

開発用GASの「プロジェクトの設定 → スクリプト プロパティ」に以下を設定する。

| プロパティ | 値 |
| --- | --- |
| `DISCORD_WORKER_BASE_URL` | デプロイ済みの開発用WorkerのHTTPSベースURL |
| `GAS_TO_WORKER_SECRET` | 開発用WorkerでGASからの認証に使う共有シークレットと同じ値 |
| `INTERNAL_SHARED_SECRET` | WorkerからのHMAC署名検証用共有シークレット |
| `DISCORD_IDEA_CHANNEL_ID` | `#これやりたい！` のチャンネルID |
| `SPREADSHEET_ID` | `Settings` と `Ideas` が入った開発用スプレッドシートのID |

シートの列は [データベース仕様](database.md) に沿って用意する。`Settings` に `guild_id`、`idea_channel_id`、`guide_message_id`、`officer_channel_id`、`officer_role_id`、`project_channel_id` を書式なしテキストで設定する。`last_idea_message_id` が空欄または未登録なら、ガイドより後の投稿を対象とする。

Botには [チャンネルごとの権限](discord-permissions.md) を付ける。投稿内容を案内に引き継ぐには Message Content Intent を有効にする。

1. 開発用サーバーで「ラズパイ体験会」などの通常投稿を1件送り、`checkIdeaPosts` を実行する。
2. `Ideas` に元投稿IDと発案者IDが登録され、`thread_id` と `initial_notice_id` が記録されることを確認する。
3. 元投稿から公開スレッドが作られ、スレッドに発案者と `@here` への案内が1件届くことを確認する。
4. 役員専用チャンネルに確認投稿とスレッドが作られ、会場判断ボタン2個が表示され、Ideas に `officer_message_id` と `officer_thread_id` が保存されることを確認する。
5. 再実行して、一般・役員スレッドと各案内、ボタン付き返信が増えないことを確認する。

処理に失敗した場合は取得位置を進めない。再実行時は保存済みのIDとDiscord上の投稿を確認して続ける。取得位置より前の投稿は処理対象から外す。

### 会場判断後の企画公開を確認する

`Settings` の `project_channel_id` に `#やってみよう！` のチャンネルIDを設定し、Ideas に `project_message_id` と `project_thread_id` の列を用意する。GASのWebアプリは最新版に再デプロイする。

1. 役員が確認用スレッドで会場判断を選択する。
2. 企画投稿チャンネルに下書きと公開スレッドが1組作られ、会場が必要なら「会場調整中」と表示されることを確認する。
3. Ideas に両方のIDが保存され、ステータスが `PROJECT_CREATED` になることを確認する。
4. 再操作しても企画が重複しないことを確認する。

公開に失敗した場合は会場判断を維持し、
`VENUE_DECIDED` のまま残す。

GASで `publishPendingProjects` を手動実行し、
未公開の企画を再処理できる。

この関数の時間主導トリガーは任意とし、
MVPの必須設定には含めない。

定期実行を追加する場合は管理担当者と合意し、
実行間隔、処理時間、無料枠への影響を確認する。

同一処理のトリガーを重複登録しない。

### 企画情報更新コマンドを確認する

Workersの新しい編集APIを先にデプロイし、その後GASを更新する。
開発用Discordの企画スレッドで、発案者または役員が次のように投稿する。

```text
!企画更新
主催者：ふら
開催日時：12月22日 17:00
最低開催人数：3人
開催形式：対面
開催内容：ラズパイ体験会
ステータス：参加者募集中
```

- 更新したい項目だけ記入する。会場も更新できる。
- ステータスは開催準備中、参加者募集中、開催決定、開催終了、中止から選ぶ。
- GASエディタで `checkProjectUpdates` を実行し、企画公開メッセージと返信を確認する。
- 再実行しても企画情報や返信が重複しないことを確認する。一般メンバーによる編集も確認する。
- 企画情報は元のDiscordメッセージに保存する。GASは企画スレッドごとの取得位置を `PROJECT_UPDATE_CURSOR_` で始まるスクリプトプロパティに保持する。Ideasの `status` は公開処理の状態として維持する。
- 自動取得が必要になった場合は `checkProjectUpdates` の時間主導トリガーを設定する。既存の `checkIdeaPosts` とは別の関数である。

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

### Discord API認可の設定（INF-5）

Workersには以下の認可用設定が必要となる。

| Workersの設定名 | Settingsの対応キー |
| --- | --- |
| `DISCORD_GUILD_ID` | `guild_id` |
| `DISCORD_IDEA_CHANNEL_ID` | `idea_channel_id` |
| `DISCORD_OFFICER_CHANNEL_ID` | `officer_channel_id` |
| `DISCORD_PROJECT_CHANNEL_ID` | `project_channel_id` |

IDは17〜20桁の数字文字列とし、
3つのチャンネルIDは互いに異なる必要がある。

GASの `DISCORD_IDEA_CHANNEL_ID` も
WorkersおよびSettingsの値と一致させる。

ローカル開発ではGit管理対象外の `.dev.vars` に
必要な設定を用意する。

実際のDiscord APIへの接続には
開発用Botと開発用サーバーを使用する。

共有開発Workerでは管理担当者が設定を登録する。
ローカル設定の変更はデプロイ済みWorkerに反映されない。

必須設定が不足または不正な場合は
Discord API操作を拒否する（Fail Closed）。

詳細は以下を参照する。

- [Discord権限仕様書](discord-permissions.md)
- [Secrets管理仕様書](secrets.md)
- [デプロイ手順書](deployment.md)

## 5. 型チェック・テスト

`backend/workers/` で実行する。

```bash
npm run cf-typegen
npx tsc --noEmit
npm test -- --run
```

Wranglerの設定やバインディング変更後は
型定義を再生成し、差分を確認する。

GASのテストは `backend/gas/` で実行する。

```bash
npm test
```

認可処理の変更時は許可・拒否の両方と
BE1〜BE4の回帰テストを確認する。

ローカルテストの成功だけでは
実環境での動作を保証しない。

## 6. 開発環境へのデプロイ

Cloudflareの開発用アカウントで認証する。

```bash
npx wrangler login
npx wrangler whoami
```

デプロイ先が開発用Workerであることを確認する。

共有開発環境へのデプロイ前には以下を確認する。

- [ ] 管理担当者の承認を得ている。
- [ ] 必須設定がすべて登録されている。
- [ ] 認可用IDが開発用Settingsと一致する。
- [ ] Bot・GAS・DBが同じ開発環境を参照している。
- [ ] 既存のSecretsと環境変数が維持される。
- [ ] 型チェックと回帰テストが成功している。
- [ ] 切り戻し先を確認している。
- [ ] 定期実行と業務操作の停止方法を確認している。

既存の環境変数を意図せず上書きしないよう、
Wrangler設定とデプロイオプションを確認する。

ダッシュボードで管理する既存の環境変数を維持するため、
--keep-varsを指定する。

このオプションはすべての設定やSecretsの維持を
保証するものではない。

デプロイ前後で必須設定と対象環境の整合性を確認する。

```bash
npx wrangler deploy --dry-run --keep-vars
npm run deploy -- --keep-vars
```

### はぶぽむのスタンプ演出（任意）

開発用Discordサーバーに登録したスタンプのIDを、対応する開発用Workerの環境変数として設定する。

- `DISCORD_IDEA_STICKER_IDS`：クラッカー、爆誕、ピコーンなど、アイデア投稿時に利用するスタンプIDをカンマ区切りで設定する。
- `DISCORD_PROJECT_STICKER_IDS`：「企画誕生！」のくす玉とロケットのスタンプIDをカンマ区切りで設定する。従来の単一設定 `DISCORD_PROJECT_STICKER_ID` も利用可能。

IDは対象サーバーのスタンプを [List Guild Stickers](https://docs.discord.com/developers/resources/sticker#list-guild-stickers) で取得できる。これらは任意の環境変数で、未設定の場合は従来の投稿を送信する。開発用と本番用のスタンプIDは分ける。

Workerは認可・ペイロード検証に成功したアイデア返信と企画公開投稿のそれぞれに、対応する候補から1種類をランダムで付ける。既存の案内と同じ投稿に添付する。Discordがスタンプ付き投稿を明確に拒否した場合は、スタンプを外して投稿を継続する。

デプロイされたURLへHTTPリクエストを送信し、正常な応答を確認する。

ルートURLの正常応答だけでは、
Discord API認可やGAS連携の成功を保証しない。

認証付きDiscord取得処理とBE1〜BE4の業務処理を確認する。
認可違反の操作が拒否されることも確認する。

確認完了後に通常運用を再開する。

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

Discord BotトークンはWorkersで管理し、
GASには保存しない。

GASからWorkersへの認証には
`GAS_TO_WORKER_SECRET` を使用する。

WorkersからGASへのHMAC署名には
`INTERNAL_SHARED_SECRET` を使用する。

2つの共有シークレットには異なる値を使用し、
開発環境と本番環境でも分離する。

認証情報の管理と更新については
[Secrets管理仕様書](secrets.md)を参照する。

本番環境へのデプロイは、チーム内で合意してから行う。

## 8. 既知の運用課題

- Node.jsの共通バージョン方針を今後確定する。
- claspの既定OAuthクライアントの廃止予定に備えて認証方式を検討する。
- 旧Next.js構成および既存CIの整理は別途行う。
