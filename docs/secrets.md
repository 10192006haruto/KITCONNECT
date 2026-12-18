
# KITCONNECT Secrets管理仕様書（MVP）

- バージョン：v0.1
- 作成日：2026-12-17
- 対応Issue：#22（INF-2）
- 関連Issue：#23（INF-3）
- ステータス：設計済み・設定および検証待ち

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
| INTERNAL_SHARED_SECRET | Yes | Workers・GAS間の認証 |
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
| DISCORD_BOT_TOKEN | Discord REST APIの認証 |
| INTERNAL_SHARED_SECRET | Workersからのリクエスト認証 |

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
| INTERNAL_SHARED_SECRET | Workers Secrets |
| DISCORD_PUBLIC_KEY | 環境変数 |
| GAS_WEB_APP_URL | 環境変数 |

現行設計ではDiscord REST APIの操作をGASが担当するため、
Workersには原則としてBotトークンを保持させない。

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

    INTERNAL_SHARED_SECRET=REPLACE_ME
    DISCORD_PUBLIC_KEY=REPLACE_ME
    GAS_WEB_APP_URL=REPLACE_ME

上記は設定形式を示す例であり、
実際の秘密情報ではない。

.dev.varsはGit管理対象外とする。

共有用のサンプルファイルを作成する場合は、
実際の設定値を含めない。

## 7. サービス間認証

### 7.1 認証方式

MVPでは開発速度を考慮し、
共有シークレット方式を採用する。

- 共有シークレット：INTERNAL_SHARED_SECRET
- 生成方法：暗号学的に安全な乱数32バイト
- 保存形式：64文字の16進数文字列
- 保存先：GAS・Cloudflare Workers
- 通信方式：HTTPS
- 送信方式：POSTリクエストのJSON本文

### 7.2 共有シークレットの生成

macOSのOpenSSLで生成する。

    openssl rand -hex 32

生成結果はGitHub、Discord、チャットなどに貼らない。

開発用と本番用で異なる値を生成する。

### 7.3 認証処理

1. WorkersでDiscord Interactionsの署名を検証する。
2. 有効な操作のみをGASへ転送する。
3. POSTリクエストのJSON本文に共有シークレットを含める。
4. GASで保存済みの共有シークレットと照合する。
5. 認証成功後、操作者および対象アイデアを検証する。
6. 認可された操作のみを実行する。

### 7.4 認証失敗時の処理

以下の場合はバックエンド処理を実行しない。

- 共有シークレットが設定されていない場合
- リクエストに共有シークレットが存在しない場合
- 保存済みの共有シークレットと一致しない場合
- リクエスト形式が不正な場合
- 操作者に必要な権限がない場合

失敗理由は秘密情報を含まない形式で返す。

GASの応答はHTTPステータスだけで判断せず、
Workers側でJSON本文の成功・失敗も確認する。

### 7.5 MVPの制約

共有シークレット方式はHMAC署名とは異なり、
メッセージ単位の完全性検証を提供しない。

また、共有シークレットの照合だけでは
再送攻撃を防止できない。

同一操作の再実行による副作用は、
バックエンド側の冪等性・排他制御によって抑制する。

HMAC-SHA256による署名認証や、
タイムスタンプを利用した再送対策は
将来的な改善候補とする。

## 8. 環境分離

| 項目 | 開発環境 | 本番環境 |
| --- | --- | --- |
| Discord Bot Token | 開発専用 | 本番専用 |
| 共有シークレット | 開発専用 | 本番専用 |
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

## 11. テスト仕様

### 11.1 設定確認

- [ ] GASに必要なスクリプトプロパティが存在する。
- [ ] Workersに共有シークレットが設定されている。
- [ ] ローカル開発用の秘密情報がGit管理対象外である。
- [ ] ステージングされた差分に秘密情報が含まれていない。
- [ ] 開発用と本番用の認証情報が分離されている。

### 11.2 認証処理

- [ ] 正しい共有シークレットで認証できる。
- [ ] 誤った共有シークレットを拒否する。
- [ ] 共有シークレットがないリクエストを拒否する。
- [ ] GAS側で設定されていない場合も処理を拒否する。
- [ ] 不正なJSONリクエストを拒否する。
- [ ] 権限外の操作者による処理を拒否する。
- [ ] 同一操作を再実行しても副作用が重複しない。
- [ ] ログやレスポンスに秘密情報が含まれない。

### 11.3 設定確認テスト結果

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
| Secrets管理方針 | 確定 |
| 設定項目の定義 | 完了 |
| サービス間認証方式 | 確定 |
| SPREADSHEET_IDの設定 | 既存設定済み |
| Discord Bot Tokenの設定 | 確認待ち |
| 共有シークレットの生成・設定 | 未実施 |
| Workers Secretsの設定 | 未実施 |
| Git管理対象外の再確認 | 未実施 |
| サービス間認証テスト | 未実施 |
| 本番環境の設定 | 未着手 |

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

### v0.1

- 認証情報の管理対象を定義した。
- GASとWorkersの設定方法を整理した。
- 共有シークレット方式を採用した。
- 環境分離およびGit管理方針を定義した。
- 認証情報の漏洩時の対応を定義した。
- 設定および認証の検証項目を定義した。
