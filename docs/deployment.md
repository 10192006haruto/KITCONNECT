# KITCONNECT 本番環境移行・デプロイ手順書（MVP）

- バージョン：v0.2（ドラフト）
- 作成日：2026-12-18
- 対応Issue：#23（INF-3）、#51（INF-5）関連

## 1. 目的

KITCONNECTを開発環境からKITHUBの本番環境へ安全に移行するため、
環境構築、デプロイ、動作確認、障害対応、引き継ぎの手順を定義する。

## 2. 関連資料

- [開発環境構築手順](setup.md)
- [データベース仕様書](database.md)
- [Discord権限設定仕様書](discord-permissions.md)
- [Secrets管理仕様書](secrets.md)
- [Discord Interactions連携仕様書](discord-interactions.md)

## 3. システム構成

- Discord：ユーザーインターフェース
- GAS：業務処理・定期実行
- Googleスプレッドシート：データ管理
- Cloudflare Workers：HTTP受信・認証・API連携
- GitHub：ソースコード・変更履歴の管理
- GitHub Actions：自動テスト

## 4. 環境分離

本番環境の名称は構成案とする。

| 項目 | 開発環境 | 本番環境 |
| --- | --- | --- |
| Discord | 開発用サーバー | KITHUBサーバー |
| Bot | KITCONNECT-dev | KITCONNECT |
| GAS | KITCONNECT-dev | KITCONNECT-prod |
| Workers | kitconnect-dev | kitconnect-prod |
| DB | KITCONNECT-dev-db | KITCONNECT-prod-db |
| Secrets | 開発専用 | 本番専用 |

環境間で認証情報、接続先、データを共有しない。

## 5. 本番移行の前提条件

- [ ] バックエンドのMVP業務処理が完成している
- [ ] Workersと共有開発用GASの統合が完了している
- [ ] 役員権限の検証が実装されている
- [ ] 重複処理防止が実装されている
- [ ] 途中失敗からの復旧処理が実装されている
- [ ] 本番用ボタン操作処理が実装されている
- [ ] 自動テストおよび結合テストが成功している
- [ ] 開発担当者および役員の承認を得ている

現在の検証用WorkersおよびGAS受信サンプルを
そのまま本番環境にデプロイしてはならない。

## 6. デプロイの流れ

1. 本番環境の管理者・担当者を確定する
2. 本番用Discordチャンネル・ロールを設定する
3. 本番用Discord Botを作成する
4. 本番用データベースを構築する
5. 本番用GASを構築する
6. 本番用Workersを構築する
7. 各環境にSecretsを設定する
8. GASとWorkersをデプロイする
9. Discord Interactions Endpointを登録する
10. 結合テストを実施する
11. 定期実行トリガーを有効化する
12. 本番運用を開始する

## 7. Discordの設定

### Bot

- KITHUBの開発チームでApplicationを管理する
- 開発用Botと本番用Botを分離する
- 必要最小限の権限を付与する
- 管理者権限は原則付与しない

### チャンネル

- アイデア投稿チャンネル
- アイデア告知チャンネル
- 役員専用確認チャンネル
- 企画投稿チャンネル

役員専用チャンネルは一般メンバーから閲覧できないようにする。
具体的な権限はdiscord-permissions.mdに従う。

## 8. データベースの構築

本番用Googleスプレッドシートを新規作成する。

### シート構成

- Ideas
- Settings

カラム定義はdatabase.mdの最新版に従う。

### Settings

| キー | 用途 |
| --- | --- |
| guild_id | 本番DiscordサーバーID |
| idea_channel_id | アイデア投稿チャンネルID |
| announcement_channel_id | 告知チャンネルID |
| officer_channel_id | 役員専用チャンネルID |
| project_channel_id | 企画投稿チャンネルID |
| officer_role_id | 役員ロールID |
| guide_message_id | ガイドメッセージID |
| last_idea_message_id | 新着投稿の取得位置 |

### 注意事項

- Discord IDは文字列として保存する
- 開発用テストデータを本番へ移行しない
- 初回取得位置をバックエンド担当者と確認する
- 過去投稿の意図しない処理や一斉通知を防止する
- 共有範囲を必要な担当者に限定する

## 9. GASの構築

### プロジェクト設定

- 本番用GASプロジェクトを新規作成する
- Apps Script APIの設定を確認する
- タイムゾーンをAsia/Tokyoに設定する

### スクリプトプロパティ

| プロパティ名 | 用途 |
| --- | --- |
| SPREADSHEET_ID | 本番DBへの接続先 |
| DISCORD_IDEA_CHANNEL_ID | アイデア投稿チャンネルID |
| DISCORD_WORKER_BASE_URL | 本番Workers接続先 |
| GAS_TO_WORKER_SECRET | Workersへの認証 |
| INTERNAL_SHARED_SECRET | Workersからの署名検証 |

Discord BotトークンはWorkersで管理する。
GASからDiscord REST APIへ直接接続しない。
最終的な必須項目はバックエンド実装と照合する。

### デプロイ手順

1. claspの認証アカウントを確認する
2. .clasp.jsonの接続先が本番用であることを確認する
3. 共有GASとのコード差分を確認する
4. 承認済みのコードを反映する
5. Webアプリとしてバージョン付きデプロイを実施する
6. 実行ユーザーとアクセス範囲を確認する
7. WebアプリURLをWorkersに設定する

外部からのリクエストに対する署名検証を必須とする。

## 10. Cloudflare Workersの構築

### デプロイ前確認

- Cloudflareの認証アカウントを確認する
- 本番用アカウントおよびWorkerを確認する
- 開発用Workerを誤って参照していないか確認する
- TypeScriptの型チェックを実施する
- Vitestの全テストを実行する

### 環境設定

| 設定名 | 用途 |
| --- | --- |
| DISCORD_BOT_TOKEN | Discord REST API認証 |
| DISCORD_PUBLIC_KEY | Discord署名検証 |
| DISCORD_APPLICATION_ID | 本番Application ID |
| DISCORD_GUILD_ID | 本番サーバーID |
| DISCORD_IDEA_CHANNEL_ID | アイデア投稿チャンネルID |
| DISCORD_OFFICER_CHANNEL_ID | 役員確認チャンネルID |
| DISCORD_PROJECT_CHANNEL_ID | 企画公開チャンネルID |
| GAS_WEB_APP_URL | 本番GASへの接続先 |
| GAS_TO_WORKER_SECRET | GASからのリクエスト認証 |
| INTERNAL_SHARED_SECRET | GASへの署名生成 |
| INTERACTIONS_TEST_MODE | 通信検証モード |

秘密情報はWorkers Secretsで管理する。

GAS_TO_WORKER_SECRETとINTERNAL_SHARED_SECRETには
異なる秘密鍵を使用する。

### Discord API認可設定（INF-5）

Workersの設定値とSettingsシートの対応を確認する。

| Workers | Settings |
| --- | --- |
| DISCORD_GUILD_ID | guild_id |
| DISCORD_IDEA_CHANNEL_ID | idea_channel_id |
| DISCORD_OFFICER_CHANNEL_ID | officer_channel_id |
| DISCORD_PROJECT_CHANNEL_ID | project_channel_id |

IDは17〜20桁の数字文字列とし、
3つのチャンネルIDは互いに異なる必要がある。

GASのDISCORD_IDEA_CHANNEL_IDも同じ値に揃える。

必須設定が不足または不正な場合、
WorkerはDiscord API操作を拒否する。

設定不足のまま新しいWorkerを有効化すると、
既存のDiscord連携も停止する可能性がある。

認可仕様の詳細は
[Discord権限仕様書](discord-permissions.md)を参照する。

### INF-5導入前の確認

- [ ] 対象WorkerとDiscordサーバーが同一環境である。
- [ ] 認可用IDがSettingsと一致する。
- [ ] 追加した2つの必須設定が登録されている。
- [ ] 既存のSecretsと環境設定が維持される。
- [ ] BotにAdministrator権限が付与されていない。
- [ ] 切り戻し先のWorkerバージョンを記録した。
- [ ] 定期実行とボタン操作の停止方法を確認した。
- [ ] GAS・Workersの回帰テストが成功している。

### 検証モード

本番環境ではINTERACTIONS_TEST_MODEを有効化しない。

INTERACTIONS_TEST_MODE=falseでは、
認証・認可されたボタン操作の業務処理を実行する。

本番公開前にinterest、venue_required、
venue_not_requiredの各処理を検証する。

### デプロイ

対象アカウント、Workerおよび設定を確認し、
承認後にデプロイする。

本番環境専用のWrangler設定とデプロイ先を確認する。
開発用Workerの設定をそのまま使用しない。

ダッシュボードで管理する既存の環境変数を
維持するため、デプロイ時は--keep-varsを指定する。

このオプションはすべての設定やSecretsの維持を
保証するものではない。

デプロイ前後で必須設定と対象環境の整合性を確認する。

以下の情報を記録する。

- GitコミットSHA
- WorkerバージョンID
- デプロイ日時
- 担当者
- 動作確認結果

## 11. Discord Interactionsの設定

本番用Discord ApplicationのInteractions Endpoint URLに、
本番WorkersのURLと/interactionsを設定する。

### 確認事項

- [ ] PING/PONGの正常応答
- [ ] 署名なしリクエストの拒否
- [ ] 不正な署名の拒否
- [ ] 対象外サーバーからの操作の拒否

## 12. 定期実行の設定

アイデアの自動検知に必要な
checkIdeaPostsの定期実行トリガーを設定する。

実行間隔はバックエンド担当者との合意後に確定する。

publishPendingProjectsは手動復旧に利用できる。
この関数の定期実行トリガーは任意とする。

追加する場合は管理担当者と合意し、
処理時間と無料枠への影響を確認する。

- 結合テスト完了前に本番トリガーを有効化しない
- 同一処理のトリガーを重複登録しない
- トリガーの所有者を把握する

## 13. 本番動作確認

### インフラ

- [ ] GASから本番DBへ接続できる
- [ ] Discord IDを文字列として保存できる
- [ ] GASからWorkersへ接続できる
- [ ] WorkersからDiscord APIへ接続できる
- [ ] WorkersからGASへ認証付き通信ができる

### Discord API認可

- [ ] 許可されたチャンネルへの操作が成功する。
- [ ] 許可範囲外のチャンネルへの操作を拒否する。
- [ ] 別サーバーへの操作を拒否する。
- [ ] 親チャンネルやBot所有者が異なるスレッドへの操作を拒否する。
- [ ] 役員・企画スレッドへのメンバー追加を拒否する。
- [ ] 不正なペイロードを拒否する。
- [ ] 拒否ログに認証情報や投稿本文が含まれない。

異常系は管理された開発環境で検証する。
本番設定を意図的に破壊するテストは実施しない。

### 業務処理

- [ ] アイデア投稿を検知できる
- [ ] 議論用スレッドが作成される
- [ ] 気になるボタン付き告知が作成される
- [ ] 気になるボタンからスレッドへ参加できる
- [ ] 役員専用スレッドが作成される
- [ ] 役員のみが会場の要否を選択できる
- [ ] 企画下書きと企画スレッドが作成される
- [ ] 再実行や連打で重複が発生しない
- [ ] 意図しないメンションが発生しない

## 14. 障害発生時の対応

### 初動対応

1. 障害の発生時刻と対象処理を確認する
2. 必要に応じて定期実行トリガーを停止する
3. ボタン操作や通知による副作用を停止する
4. WorkersおよびGASのログを確認する
5. データベースの処理状態を確認する
6. 開発メンバーに状況を共有する

認証情報をログやDiscordに出力しない。

### INF-5の導入順序

1. 管理担当者の承認を得る。
2. 定期実行とボタン操作による副作用を停止する。
3. 既存の設定と正常なバージョンを記録する。
4. 必須設定を準備し、対象環境との一致を確認する。
5. 承認済みのWorkerバージョンをデプロイする。
6. 認証・認可およびBE1〜BE4の結合テストを行う。
7. 問題がないことを確認して運用を再開する。
8. ログ、実行時間、API呼び出し数を確認する。

設定変更操作自体がデプロイを伴う場合があるため、
変更前に対象環境と適用タイミングを確認する。

### 切り戻し

Workersはバージョン管理機能を利用し、
互換性のある直前の正常なバージョンへ切り戻す。

INF-5以前のバージョンへ戻す場合、
Discord APIの操作範囲制限が失われる可能性がある。

コードの切り戻しと認証情報の復旧は別に判断する。
漏洩した認証情報を再利用してはならない。

切り戻し後は設定・認証・業務処理を再確認し、
安全性を確認するまで通常運用を再開しない。

GASは既存のWebアプリデプロイを
直前の正常なバージョンへ変更する。

定期実行処理については、
GASプロジェクトの実行コードも復元する。

データベースの変更やDiscord上の投稿は
コードの切り戻しだけでは復元されない。
個別に復旧方法を判断する。

### 障害記録

- 発生日時
- 発生箇所
- 影響範囲
- 原因
- 対応内容
- 再発防止策

## 15. 管理体制と引き継ぎ

特定の個人アカウントへの依存を避ける。

| 管理対象 | 担当 |
| --- | --- |
| Discord Application | Discord開発チーム |
| KITHUBサーバー権限 | KITHUB管理者 |
| GAS・Google Sheets | バックエンド・インフラ担当 |
| Cloudflare Workers | インフラ担当 |
| GitHub | 開発チーム |

### 引き継ぎ項目

- [ ] 管理者・共同管理者の明確化
- [ ] 各サービスのアクセス権限
- [ ] デプロイ手順
- [ ] Secretsの安全な再設定手順
- [ ] 障害対応手順
- [ ] 定期実行トリガーの所有者
- [ ] GASデプロイの所有者
- [ ] 担当者交代時の認証情報更新

GASプロジェクトの所有権移転だけでは、
既存のバージョン付きデプロイの所有者は変更されない。

担当者交代時には再デプロイおよび
トリガーの再作成を確認する。

## 16. 参考資料

- https://developers.cloudflare.com/workers/configuration/secrets/
- https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/
- https://developers.google.com/apps-script/concepts/deployments
- https://developers.google.com/apps-script/guides/versions

## 17. 変更履歴

### v0.2

- INF-5の認可用必須設定を追加した。
- Botトークンの管理先をWorkersに統一した。
- 検証モードの説明を現行実装に合わせた。
- 認可設定の導入前確認と動作確認項目を追加した。
- INF-5の導入順序と切り戻し時の注意事項を追加した。

### v0.1

- 本番環境移行方針を定義
- デプロイ手順を整理
- 本番移行の前提条件を定義
- 障害対応および引き継ぎ手順を整理
