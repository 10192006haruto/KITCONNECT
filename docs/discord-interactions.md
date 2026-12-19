# KITCONNECT Discord Interactions連携仕様書（MVP）

- バージョン：v0.1
- 作成日：2026-12-18
- 対応Issue：#23（INF-3）

## 1. 目的

Discord上で発生したボタン操作をCloudflare Workersで受信し、Google Apps Script（GAS）へ安全に転送する通信基盤を構築する。

また、処理結果を操作したユーザー本人に返却できるようにする。

## 2. システム構成

- Discord：ユーザーインターフェース
- Cloudflare Workers：署名検証、Interaction受付、GASへの転送
- GAS：サービス間認証、操作データの受信、業務処理
- Googleスプレッドシート：業務データの永続化

### 通信経路

Discord → Cloudflare Workers → GAS → Cloudflare Workers → Discord

## 3. ボタン操作仕様

| ボタン | action | custom_id |
| --- | --- | --- |
| 気になる | interest | interest:idea_id |
| 会場を借りる | venue_required | venue_required:idea_id |
| 会場を借りない | venue_not_required | venue_not_required:idea_id |

idea_idには元のアイデア投稿IDを使用する。

## 4. WorkersからGASへの通信仕様

- 通信方式：HTTPS
- HTTPメソッド：POST
- データ形式：JSON
- 認証方式：HMAC-SHA256
- タイムアウト：15秒

### 操作データ

- action：操作種別
- idea_id：対象アイデアID
- user_id：操作者のDiscord ID
- guild_id：対象サーバーID
- interaction_id：Interaction ID

Discord IDはすべて文字列として扱う。

### リクエスト形式

- timestamp：Unix時刻（ミリ秒）
- payload：操作データをJSON文字列化したもの
- signature：HMAC-SHA256署名（64桁の16進数文字列）

署名対象は timestamp、ピリオド、payloadを連結した文字列とする。

秘密鍵と署名対象文字列はUTF-8として扱う。

### 応答形式

- success：処理結果を表すboolean
- code：処理結果を表す文字列

検証環境では正常受信時に success=true、code=OK を返却する。

## 5. Discordへの応答

- 正常なボタン操作に対して遅延応答を返す。
- Workersの非同期処理でGASへ操作情報を転送する。
- GASの応答後にDiscordの元のInteraction応答を更新する。
- 結果通知は操作した本人だけに表示する。
- Discordへの初回応答は3秒以内に行う設計とする。

## 6. セキュリティ対策

- Ed25519によるDiscordリクエストの署名検証
- HMAC-SHA256によるWorkers・GAS間の認証
- 5分を超える時刻差を持つ署名付きリクエストの拒否
- 対象サーバーIDおよびアプリケーションIDによるアクセス対象の限定
- Discord IDの形式検証
- GASへの通信先URLの検証
- 許可されたGoogleドメインへのリダイレクト限定
- Botトークン、秘密鍵、Interactionトークンのログ出力禁止
- 検証モードの明示的な有効化

## 7. 環境設定

| 設定名 | 用途 |
| --- | --- |
| DISCORD_PUBLIC_KEY | Discord署名検証用の公開鍵 |
| DISCORD_APPLICATION_ID | 対象アプリケーションID |
| DISCORD_GUILD_ID | 対象サーバーID |
| GAS_WEB_APP_URL | GAS WebアプリURL |
| INTERNAL_SHARED_SECRET | WorkersからGASへの署名用秘密鍵 |
| INTERACTIONS_TEST_MODE | 検証モードの有効化 |

実環境の設定値および認証情報はGitHubにコミットしない。

GASからWorkersへの通信に使用するGAS_TO_WORKER_SECRETとは秘密鍵を分離する。

## 8. ファイル構成

| ファイル | 用途 |
| --- | --- |
| src/index.ts | HTTP受付・処理制御 |
| src/discord-api.ts | Discord REST API通信 |
| src/gas-api.ts | GASへの署名付き通信 |
| src/interaction.ts | ボタン操作内容の解析 |
| src/interaction-response.ts | Discordへの処理結果通知 |
| test/index.spec.ts | HTTP受信・統合テスト |
| test/gas-api.spec.ts | GAS通信の単体テスト |
| test/interaction.spec.ts | ボタン解析の単体テスト |

上記のファイルはbackend/workers配下に配置する。

## 9. テスト結果

実施日：2026-12-18

### 自動テスト

| テスト対象 | 結果 |
| --- | --- |
| Discord Interactions・統合処理 | 16/16 PASS |
| GAS API通信 | 8/8 PASS |
| ボタン操作解析 | 8/8 PASS |
| 合計 | 32/32 PASS |
| TypeScript型チェック | PASS |

### 実環境テスト

- 検証用Worker：kitconnect-interactions-check
- 検証用GAS：KITCONNECT-interactions-check

| テスト項目 | 結果 |
| --- | --- |
| 気になるボタン | PASS |
| 会場を借りるボタン | PASS |
| 会場を借りないボタン | PASS |
| GASへの認証付き通信 | PASS |
| GAS実行完了 | 3/3 |
| 本人限定の成功通知 | 3/3 |

### GAS実行時間

- 0.373秒
- 0.273秒
- 0.458秒
- 平均：0.368秒

上記はGAS自体の実行時間であり、通信全体の応答時間ではない。

### 検証時の制約

3種類のボタンを個別に操作し、それぞれ成功通知が返ることを確認した。

GASの実行履歴は確認済みだが、詳細ログによるactionの個別照合は実施できていない。

また、検証用GASでは実際の業務処理やスプレッドシートへの書き込みを行っていない。

## 10. バックエンドとの連携

バックエンド実装では、受信したactionに応じて以下の処理を呼び出す。

- interest：議論用スレッドへの参加
- venue_required：会場を借りる判断の記録
- venue_not_required：会場を借りない判断の記録

共有開発環境KITCONNECT-devへの受信処理の統合は、バックエンド担当者と調整して実施する。

## 11. 残タスク

- 共有開発用GASへのHTTP受信処理の統合
- 実際の業務処理の呼び出し
- 役員権限の検証
- Interaction IDによる重複処理防止
- 途中失敗への復旧処理
- 検証モードから通常運用への移行
- 共有開発環境での結合テスト
- 本番環境への反映

現時点の成果は通信基盤の構築・検証であり、実際の企画立ち上げを含む業務処理全体の完成を保証するものではない。