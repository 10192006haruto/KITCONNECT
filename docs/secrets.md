
# KITCONNECT Secrets管理仕様書（MVP）

- バージョン：v0.2
- 作成日：2026-12-17
- 対応Issue：#22（INF-2）
- 関連Issue：#23（INF-3）、#51（INF-5）
- ステータス：実装反映済み・INF-5実環境検証待ち

## 1. 目的

KITCONNECTで使用する認証情報および環境設定を
安全に管理するための方針を定義する。

認証情報の漏洩、意図しない外部公開、
開発環境と本番環境の混同を防止する。

## 2. 基本方針

- 秘密情報をソースコードに直接記述しない。
- 秘密情報をGitHubにコミットしない。
- 秘密情報をGoogleスプレッドシートに保存しない。
- 各コンポーネントに必要な認証情報のみを保持する。
- 開発環境と本番環境で認証情報を分離する。
- 通信にはHTTPSを使用する。
- 秘密情報をログに出力しない。

## 3. 管理対象

| 設定項目 | 秘密情報 | 用途 |
| --- | --- | --- |
| DISCORD_BOT_TOKEN | Yes | Discord REST APIの認証 |
| INTERNAL_SHARED_SECRET | Yes | WorkersからGASへのHMAC署名 |
| GAS_TO_WORKER_SECRET | Yes | GASからWorkersへのBearer認証 |
| DISCORD_WORKER_BASE_URL | No | GASからWorkersへの接続先 |
| DISCORD_PUBLIC_KEY | No | Discord Interactionsの署名検証 |
| GAS_WEB_APP_URL | No | GASへの接続先 |
| SPREADSHEET_ID | No | DBへの接続先 |
| Discord Server ID | No | 対象サーバーの識別 |
| Discord Channel ID | No | 対象チャンネルの識別 |
| Discord Role ID | No | 役員ロールの識別 |

Discordの公開鍵や各種IDは秘密情報ではないが、
実環境の設定値を不用意に公開しない。

Discord Interactionsで取得する一時的な
Interaction Tokenも認証情報として扱い、
ログや永続ストレージに保存しない。

## 4. GASの設定

GASのScript Propertiesを使用する。

| プロパティ名 | 用途 |
| --- | --- |
| SPREADSHEET_ID | 接続先スプレッドシート |
| DISCORD_WORKER_BASE_URL | WorkersのHTTPSベースURL |
| DISCORD_IDEA_CHANNEL_ID | アイデア投稿チャンネルID |
| GAS_TO_WORKER_SECRET | WorkersへのBearer認証 |
| INTERNAL_SHARED_SECRET | WorkersからのHMAC署名検証 |

Discord BotトークンはGASに保存しない。
Discord REST APIはWorkersを経由して利用する。

### 設定手順

1. 対象のGASプロジェクトを開く。
2. プロジェクトの設定を開く。
3. スクリプトプロパティを追加する。
4. 必要な設定値を登録する。
5. 設定を保存する。

### アクセス制御

Script Propertiesは同一スクリプト内で共有されるため、
プロジェクトの編集者から秘密情報を隠す用途には適さない。

そのため、GASの編集権限は信頼できる
開発担当者に限定する。

## 5. Cloudflare Workersの設定

| 設定名 | 管理方法 |
| --- | --- |
| DISCORD_BOT_TOKEN | Workers Secrets |
| GAS_TO_WORKER_SECRET | Workers Secrets |
| INTERNAL_SHARED_SECRET | Workers Secrets |
| DISCORD_PUBLIC_KEY | 環境変数またはSecrets |
| DISCORD_APPLICATION_ID | 環境変数またはSecrets |
| DISCORD_GUILD_ID | 環境変数またはSecrets |
| DISCORD_IDEA_CHANNEL_ID | 環境変数またはSecrets |
| DISCORD_OFFICER_CHANNEL_ID | 環境変数またはSecrets |
| DISCORD_PROJECT_CHANNEL_ID | 環境変数またはSecrets |
| GAS_WEB_APP_URL | 環境変数またはSecrets |
| INTERACTIONS_TEST_MODE | 環境変数 |

Discord REST APIの認証はWorkersが担当する。

上記11項目をWranglerの必須設定として管理する。
秘密情報ではない設定も不用意に公開しない。

### Discord API認可設定（INF-5）

| Workers | Settings |
| --- | --- |
| DISCORD_GUILD_ID | guild_id |
| DISCORD_IDEA_CHANNEL_ID | idea_channel_id |
| DISCORD_OFFICER_CHANNEL_ID | officer_channel_id |
| DISCORD_PROJECT_CHANNEL_ID | project_channel_id |

IDは17〜20桁の数字文字列とする。
3つのチャンネルIDは互いに異なる必要がある。

GASのDISCORD_IDEA_CHANNEL_IDも一致させる。

必須の認可設定が不足または不正な場合、
Discord API操作を拒否する。

設定はデプロイ前に準備する。
認可仕様は[Discord権限仕様書](discord-permissions.md)を参照する。

### Secretsの設定

対象Workerが開発環境であることを確認した上で、
以下のコマンドを使用する。

    cd backend/workers
    npx wrangler secret put INTERNAL_SHARED_SECRET

設定値は対話式の入力欄から登録する。

wrangler secret putはWorkerの新しいバージョンを
作成し、デプロイするため、対象環境に注意する。

### 設定確認

    npx wrangler secret list

設定名のみを確認し、秘密情報の実値は出力しない。

## 6. ローカル開発環境

Workersのローカル開発では、
backend/workers/.dev.varsを利用する。

設定項目の例：

    DISCORD_BOT_TOKEN=REPLACE_ME
    GAS_TO_WORKER_SECRET=REPLACE_ME
    INTERNAL_SHARED_SECRET=REPLACE_ME
    DISCORD_PUBLIC_KEY=REPLACE_ME
    DISCORD_APPLICATION_ID=REPLACE_ME
    DISCORD_GUILD_ID=REPLACE_ME
    DISCORD_IDEA_CHANNEL_ID=REPLACE_ME
    DISCORD_OFFICER_CHANNEL_ID=REPLACE_ME
    DISCORD_PROJECT_CHANNEL_ID=REPLACE_ME
    GAS_WEB_APP_URL=REPLACE_ME
    INTERACTIONS_TEST_MODE=true

上記は設定形式を示す例であり、
実際の秘密情報ではない。

.dev.varsはGit管理対象外とする。

共有用のサンプルファイルを作成する場合は、
実際の設定値を含めない。

## 7. サービス間認証

### 7.1 認証方式

通信方向ごとに異なる共有シークレットを使用する。

| 通信方向 | 設定名 | 認証方式 |
| --- | --- | --- |
| GASからWorkers | GAS_TO_WORKER_SECRET | Bearer認証 |
| WorkersからGAS | INTERNAL_SHARED_SECRET | HMAC-SHA256 |

- 生成方法：暗号学的に安全な乱数32バイト
- 保存形式：64文字の小文字16進数文字列
- 保存先：GAS・Cloudflare Workers
- 通信方式：HTTPS

同じ通信方向では両コンポーネントの値を一致させる。
異なる通信方向や環境では値を再利用しない。

### 7.1.1 旧設定名との互換性

GAS_TO_WORKER_SECRETを正規の設定名とする。

旧設定名WORKER_GAS_SHARED_SECRETは、
正規の設定が未設定または空の場合の互換用とする。

新旧2種類の秘密情報を同時に受理する仕組みではない。

旧設定を残す場合は値を一致させ、
不要になった場合は管理担当者の承認を得て削除する。

古い秘密情報への意図しないフォールバックを防止する。

### 7.2 共有シークレットの生成

macOSのOpenSSLで生成する。

    openssl rand -hex 32

生成結果はGitHub、Discord、チャットなどに貼らない。

通信方向ごとに異なる値を生成する。
開発用と本番用でも異なる値を生成する。

### 7.3 認証処理

#### WorkersからGAS

1. WorkersでDiscord InteractionsのEd25519署名を検証する。
2. 有効な操作のみをGASへの転送対象とする。
3. timestamp.payloadをHMAC-SHA256で署名する。
4. タイムスタンプ、ペイロード、署名をGASへ送信する。
5. GASで署名とタイムスタンプを検証する。
6. 操作者と対象アイデアを検証する。
7. 認可された業務操作のみを実行する。

署名およびリクエスト形式は以下のとおりとする。

| 項目 | 仕様 |
| --- | --- |
| アルゴリズム | HMAC-SHA256 |
| 署名対象 | timestamp + "." + payload |
| 鍵 | INTERNAL_SHARED_SECRET |
| 鍵の文字コード | UTF-8 |
| 署名対象の文字コード | UTF-8 |
| 署名の出力形式 | 64文字の小文字16進数 |
| timestamp | UNIX時刻のミリ秒、安全な整数 |
| payload | JSONを文字列化した値 |
| signature | HMAC署名の文字列 |
| 許容時刻差 | 前後300000ミリ秒以内 |
| 受信本文の上限 | UTF-16コード単位で8192 |

Workersはtimestamp、payload、signatureを
含むJSONオブジェクトをGASへ送信する。

共有シークレットは16進数からバイト列に復号せず、
保存された文字列をUTF-8でエンコードして鍵に使用する。

署名対象は送信時のpayload文字列そのものとする。
署名検証前にpayloadを再シリアライズしない。

受信本文の上限は外側のJSON本文全体に適用する。
空の本文も拒否する。

共有シークレットそのものは送信しない。

#### GASからWorkers

1. GASからAuthorizationヘッダーにBearer認証情報を送信する。
2. Workersで保存済みの共有シークレットと照合する。
3. Discord API操作の対象と内容を検証する。
4. 認可された操作のみをBotトークンで実行する。

専用取得ルートでは共有シークレットに
64文字の小文字16進数形式を要求する。

汎用プロキシではBearer認証情報の一致を検証する。
両方のルートで利用できる形式に設定を統一する。

### 7.4 認証失敗時の処理

以下の場合はバックエンド処理を実行しない。

- 共有シークレットが設定されていない場合
- 必要なBearer認証情報または署名が存在しない場合
- Bearer認証情報またはHMAC署名が一致しない場合
- HMAC認証のタイムスタンプが許容範囲外の場合
- Discord APIの認可設定が不足または不正な場合
- 許可されていないDiscord API操作の場合
- リクエスト形式が不正な場合
- 操作者に必要な権限がない場合

失敗理由は秘密情報を含まない形式で返す。

GASの応答はHTTPステータスだけで判断せず、
Workers側でJSON本文の成功・失敗も確認する。

### 7.5 MVPの制約

WorkersからGASへの通信ではHMAC署名により
メッセージの完全性を検証する。

タイムスタンプ検証により古いリクエストを拒否するが、
許容時間内の再送を完全には防止できない。

同一操作の再実行による副作用は、
バックエンド側の冪等性・排他制御によって抑制する。

GASからWorkersへのBearer認証は、
認証情報を知る者による許可範囲内の操作を防げない。

INF-5ではDiscord APIの操作範囲を制限するが、
認証情報の漏洩による影響を完全には排除できない。

リクエスト単位の再送検知、認証情報の短寿命化、
追加のレート制限は今後の検討事項とする。

## 8. 環境分離

| 項目 | 開発環境 | 本番環境 |
| --- | --- | --- |
| Discord Bot Token | 開発専用 | 本番専用 |
| GAS_TO_WORKER_SECRET | 開発専用 | 本番専用 |
| INTERNAL_SHARED_SECRET | 開発専用 | 本番専用 |
| Discord Server ID | 開発用 | 本番用 |
| Discord Channel ID | 開発用 | 本番用 |
| Worker URL | 開発用 | 本番用 |
| Discord Public Key | 開発Application用 | 本番Application用 |
| GAS Web App URL | 開発用 | 本番用 |
| Spreadsheet ID | 開発DB用 | 本番DB用 |

開発用認証情報を本番環境で再利用しない。

本番環境はMVP統合テストの完了後に構築する。

## 9. Git管理方針

以下のファイルをGit管理対象外とする。

- .env
- .env.*
- .dev.vars
- .dev.vars.*
- .clasp.json
- .clasprc.json

秘密情報を含まないサンプルファイルは
Git管理対象とすることができる。

コミット前にはステージングされた差分を確認し、
認証情報が含まれていないことを確認する。

既に追跡されているファイルについては、
.gitignoreへの追加だけでは追跡を解除できないため注意する。

## 10. 漏洩時の対応

1. 影響範囲を確認する。
2. 漏洩した認証情報を無効化または再生成する。
3. GAS・Workersの設定値を更新する。
4. 必要に応じてデプロイを更新する。
5. 不正な操作やアクセスの有無を確認する。
6. 関係する管理担当者へ共有する。

Botトークンが漏洩した場合は、
Discord Developer Portalでトークンをリセットする。

Git履歴に秘密情報が含まれた場合は、
ファイルの削除だけでは十分ではない。

秘密情報の無効化を優先し、
必要に応じてGit履歴の修正を行う。

### 10.1 ローテーションの基本方針

認証情報のローテーションとは、
新しい認証情報への交換と古い認証情報の無効化を指す。

以下の場合に実施を検討する。

- 認証情報の漏洩または漏洩の疑いがある場合
- 認証情報へアクセスできる担当者が変更された場合
- 定期的なセキュリティ見直しを行う場合

現行実装では新旧の共有シークレットを
同時に受理する仕組みを提供していない。

そのため、通常のローテーションは
計画停止を前提として実施する。

漏洩時は通常の計画停止を待たず、
影響範囲の制限と認証情報の無効化を優先する。

### 10.2 更新対象

| 認証情報 | 更新先 |
| --- | --- |
| GAS_TO_WORKER_SECRET | GAS・Workers |
| INTERNAL_SHARED_SECRET | GAS・Workers |
| DISCORD_BOT_TOKEN | Discord Developer Portal・Workers |

開発環境と本番環境を混同しない。
変更対象の環境と認証情報を事前に特定する。

### 10.3 更新前の準備

- [ ] 管理担当者の承認を得る。
- [ ] 対象環境と変更対象を確認する。
- [ ] 現在のデプロイバージョンを記録する。
- [ ] 定期実行とボタン操作による副作用を停止する。
- [ ] 実行中の業務処理が終了したことを確認する。
- [ ] 旧設定名の有無を確認する。
- [ ] 更新後の検証方法を確認する。

停止方法が確立されていない場合は、
通常のローテーションを開始しない。

### 10.4 GAS_TO_WORKER_SECRETの更新

1. 暗号学的に安全な乱数32バイトから新しい値を生成する。
2. GASとWorkersの対象環境を再確認する。
3. WorkersのGAS_TO_WORKER_SECRETを更新する。
4. GASの同名のScript Propertiesを更新する。
5. 旧設定名が残っている場合は新しい値に揃えるか削除する。
6. 新しい認証情報で認証付き取得処理が成功することを確認する。
7. 古い認証情報が拒否されることを確認する。
8. 認可範囲外の操作が拒否されることを確認する。

旧設定名WORKER_GAS_SHARED_SECRETに
古い値を残さない。

古い認証情報の拒否確認は、
管理された環境で副作用のない方法を使用する。

### 10.5 INTERNAL_SHARED_SECRETの更新

1. 他の認証情報とは異なる新しい値を生成する。
2. GASのINTERNAL_SHARED_SECRETを更新する。
3. Workersの同名のSecretsを更新する。
4. 新しい値で生成したHMAC署名が受理されることを確認する。
5. 古い値で生成したHMAC署名が拒否されることを確認する。
6. 改変されたペイロードと不正な時刻が拒否されることを確認する。

共有シークレットそのものを
リクエスト本文やログに出力しない。

### 10.6 Discord Botトークンの更新

1. 対象のDiscord Applicationを確認する。
2. Discord Developer PortalでBotトークンをリセットする。
3. WorkersのDISCORD_BOT_TOKENを更新する。
4. Botの認証と対象チャンネルへの接続を確認する。
5. Botの権限が必要最小限であることを確認する。

BotトークンはGASへ登録しない。
漏洩したトークンは再利用しない。

### 10.7 更新後の確認と運用再開

- [ ] 新しい認証情報で正常に認証できる。
- [ ] 古い認証情報が拒否される。
- [ ] 許可範囲外のDiscord API操作が拒否される。
- [ ] BE1からBE4の業務処理が正常に動作する。
- [ ] 投稿やスレッドが重複生成されない。
- [ ] ログに認証情報や投稿本文が含まれない。
- [ ] 旧設定名から古い値に戻らない。

確認完了後に管理担当者の承認を得て、
定期実行とボタン操作を再開する。

実施日、担当者、対象環境、更新対象の設定名、
検証結果を記録する。

認証情報の実値は記録しない。

### 10.8 更新失敗時の対応

認証失敗や業務処理の異常が発生した場合は、
通常運用を再開せず、設定とデプロイ状態を確認する。

コードの切り戻しと認証情報の復旧は別に判断する。
切り戻しによって古い認証情報や
INF-5以前の認可範囲が復活しないよう注意する。

漏洩した認証情報への切り戻しは禁止する。
必要に応じて新しい認証情報を再生成する。

安全性を確認できない場合は運用停止を継続する。

ローテーション手順の実環境検証は未実施である。
具体的な停止方法と検証方法は導入前に確定する。

## 11. テスト仕様

### 11.1 設定確認

- [ ] GASに必要なスクリプトプロパティが存在する。
- [ ] WorkersにBotトークンが設定されている。
- [ ] GASとWorkersに方向別の共有シークレットが設定されている。
- [ ] 2種類の共有シークレットが分離されている。
- [ ] 認可用IDがSettingsと一致する。
- [ ] 旧設定名から古い秘密情報にフォールバックしない。
- [ ] ローカル開発用の秘密情報がGit管理対象外である。
- [ ] ステージングされた差分に秘密情報が含まれていない。
- [ ] 開発用と本番用の認証情報が分離されている。

### 11.2 認証処理

- [ ] 正しいBearer認証情報で認証できる。
- [ ] 正しいHMAC署名で認証できる。
- [ ] 不正なHMAC署名を拒否する。
- [ ] 改変されたペイロードを拒否する。
- [ ] 許容時刻差を超えたリクエストを拒否する。
- [ ] 許可範囲外のDiscord API操作を拒否する。
- [ ] 認可設定が不足した場合に操作を拒否する。
- [ ] 誤った共有シークレットを拒否する。
- [ ] 共有シークレットがないリクエストを拒否する。
- [ ] GAS側で設定されていない場合も処理を拒否する。
- [ ] 不正なJSONリクエストを拒否する。
- [ ] 権限外の操作者による処理を拒否する。
- [ ] 同一操作を再実行しても副作用が重複しない。
- [ ] ログやレスポンスに秘密情報が含まれない。

### 11.3 設定確認テスト結果

以下は2026-12-17時点の初期設定の検証記録であり、
INF-5導入後の実環境検証結果ではない。

実施日：2026-12-17

検証環境：

- Google Apps Script：KITCONNECT-dev
- Cloudflare Workers：kitconnect-dev

| テスト項目 | 結果 |
| --- | --- |
| SPREADSHEET_IDの存在確認 | PASS |
| INTERNAL_SHARED_SECRETの存在確認 | PASS |
| 共有シークレットの形式検証 | PASS |
| GAS関数の正常終了 | PASS |
| Workers Secretsの登録確認 | PASS |
| 秘密情報をログに出力しないこと | PASS |
| 秘密情報関連ファイルのGit除外設定 | PASS（5項目） |
| 対象ファイルがGitで未追跡であること | PASS |

GAS側では共有シークレットの存在と、
64文字の16進数文字列であることを確認した。

Workers側ではwrangler secret listを使用し、
INTERNAL_SHARED_SECRETの登録を確認した。

なお、サービス間の共有シークレットの一致および
実際の認証処理についてはINF-3で検証する。

認証処理の実装および連携テストは、
INF-3およびバックエンド実装時に行う。

## 12. 現在の進捗

| 項目 | 状態 |
| --- | --- |
| Secrets管理方針 | 現行実装に合わせて更新 |
| 設定項目の定義 | 完了 |
| 双方向のサービス間認証 | 実装済み |
| Discord API認可処理 | 実装済み |
| Wranglerの必須設定・型定義 | 更新済み |
| INF-5導入後の開発環境設定 | 確認待ち |
| INF-5導入後の実環境検証 | 未実施 |
| 認証情報のローテーション実施 | 未実施 |
| 本番環境の設定 | 未着手 |

実装済みであることと、
実環境での検証が完了していることを区別する。

## 13. 参考資料

- Google Apps Script Properties Service
  https://developers.google.com/apps-script/guides/properties
- Google Apps Script Web Apps
  https://developers.google.com/apps-script/guides/web
- Cloudflare Workers Secrets
  https://developers.cloudflare.com/workers/configuration/secrets/
- Cloudflare Workers Environment Variables
  https://developers.cloudflare.com/workers/configuration/environment-variables/

## 14. 変更履歴

### v0.2

- Botトークンの管理先をWorkersに統一した。
- 通信方向別の共有シークレットを定義した。
- HMAC署名とBearer認証の現行仕様を反映した。
- INF-5の認可設定と環境分離を追記した。
- 旧設定名との互換性と残存リスクを明記した。
- テスト仕様と進捗を更新した。
- 認証情報のローテーション手順を追加した。

### v0.1

- 認証情報の管理対象を定義した。
- GASとWorkersの設定方法を整理した。
- 共有シークレット方式を採用した。
- 環境分離およびGit管理方針を定義した。
- 認証情報の漏洩時の対応を定義した。
- 設定および認証の検証項目を定義した。
