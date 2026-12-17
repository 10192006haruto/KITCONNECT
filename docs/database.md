# KITCONNECT データベース仕様書（MVP）

- バージョン：v0.1
- 作成日：2026-12-17
- 対応Issue：#22（INF-2）
- 使用技術：Googleスプレッドシート
- 接続元：Google Apps Script（GAS）

## 1. 目的

KITCONNECTにおけるアイデア、回答状況、通知状況、
企画化の処理状態および環境設定を永続的に管理する。

アイデアやフィードバックの本文はDiscord上で管理し、
データベースには処理に必要なIDや状態を保存する。

## 2. データベース構成

開発環境のスプレッドシート名：KITCONNECT-dev-db

| シート名 | 用途 |
| --- | --- |
| Ideas | アイデアと処理状態の管理 |
| Responses | 回答対象者と回答状況の管理 |
| Settings | Discordの接続先および取得位置の管理 |

### 命名規則

- シート名はPascalCaseとする。
- カラム名および設定キーはsnake_caseとする。
- Discordの各種IDは文字列として管理する。

## 3. Ideas

アイデア1件につき1行を登録する。

| カラム名 | データ型 | 必須 | 用途 |
| --- | --- | --- | --- |
| idea_id | string | Yes | 元のアイデア投稿のメッセージID |
| author_id | string | Yes | アイデア投稿者のユーザーID |
| thread_id | string | No | 議論用スレッドID |
| status | string | Yes | アイデアの処理状態 |
| created_at | string | Yes | アイデアの投稿日時 |
| last_message_id | string | No | スレッド内の返信取得位置 |
| initial_notice_id | string | No | 初回通知のメッセージID |
| completion_notice_id | string | No | 全員回答完了通知のメッセージID |
| last_reminder_date | string | No | 最終リマインド実行日 |
| project_message_id | string | No | 企画立ち上げメッセージID |
| project_thread_id | string | No | 企画用スレッドID |

### 一意性制約

- idea_idを論理的な主キーとする。
- 同一のidea_idを重複登録しない。
- スレッド作成前など、未確定のIDは空欄とする。

### ステータス

ステータスの保存値は以下を候補とし、
バックエンド担当者との合意後に確定する。

| 保存値（案） | 意味 |
| --- | --- |
| OPEN | 回答受付中 |
| ANSWERED | 全員回答済み |
| PROJECT_CREATED | 企画化済み |

状態遷移：

OPEN → ANSWERED → PROJECT_CREATED

全員回答完了後も、元のスレッドでの議論は継続可能とする。

## 4. Responses

アイデアごとの回答対象者および初回回答を管理する。

回答対象者1人につき1行を登録する。

| カラム名 | データ型 | 必須 | 用途 |
| --- | --- | --- | --- |
| idea_id | string | Yes | 対象アイデアのID |
| user_id | string | Yes | 回答対象者のユーザーID |
| response_message_id | string | No | 初回回答のメッセージID |
| responded_at | string | No | 初回回答日時 |

### 一意性制約

- idea_idとuser_idの組み合わせを論理的な複合主キーとする。
- idea_idはIdeasシートに存在するIDと対応させる。
- 同一ユーザーによる追加発言は重複登録しない。

### 回答済みの判定

- response_message_idが空欄：未回答
- response_message_idが設定済み：回答済み

投稿者本人、Bot、回答対象外のユーザーは集計対象外とする。

回答対象者はアイデアの受付時点で確定する。

## 5. Settings

システムの環境設定および処理位置を管理する。

### カラム定義

| カラム名 | データ型 | 必須 | 用途 |
| --- | --- | --- | --- |
| key | string | Yes | 設定項目名 |
| value | string | 項目による | 設定値 |

### 設定項目

| キー | 用途 |
| --- | --- |
| guild_id | 対象DiscordサーバーID |
| idea_channel_id | アイデア投稿チャンネルID |
| project_channel_id | 企画投稿チャンネルID |
| target_role_id | 回答対象者のロールID |
| guide_message_id | 除外対象のガイドメッセージID |
| last_idea_message_id | アイデア投稿の取得位置 |

### 制約

- keyを論理的な主キーとする。
- 同一のkeyを重複登録しない。
- 環境ごとに設定値を分離する。
- 初回起動時の取得位置についてはバックエンド側で定義する。

## 6. シート間の関連

Ideas 1件に対して、Responsesは複数件存在する。

- Ideas.idea_id：論理的な主キー
- Responses.idea_id：論理的な外部キー
- Responses.idea_id + user_id：論理的な複合主キー

GoogleスプレッドシートはRDBMSではないため、
主キー、外部キー、一意性などの制約は
バックエンドの処理によって保証する。

Settingsは環境設定用の独立したシートとする。

## 7. データの保存形式

### Discord ID

Discord IDは数値型ではなく文字列型として扱う。

JavaScriptのNumber型への変換を避け、
長い整数値の精度が失われないようにする。

IDを保存するセルは書式なしテキストとして扱う。

### 日時

日時の保存形式はISO 8601形式（UTC）を推奨する。

例：

2026-12-17T04:00:00.000Z

### リマインド実行日

last_reminder_dateは日本標準時（JST）を基準とした
YYYY-MM-DD形式で管理する方針とする。

例：

2026-12-17

## 8. 接続設定

GASのスクリプトプロパティを利用して
接続先のスプレッドシートIDを管理する。

| プロパティ名 | 用途 |
| --- | --- |
| SPREADSHEET_ID | 接続対象のスプレッドシートID |

### 設定手順

1. GASプロジェクトを開く。
2. プロジェクトの設定を開く。
3. スクリプトプロパティを追加する。
4. SPREADSHEET_IDに対象スプレッドシートのIDを設定する。
5. 設定を保存する。

接続先の実際のIDは本ドキュメントに記載しない。

## 9. セキュリティ・運用方針

- 開発環境と本番環境を分離する。
- スプレッドシートの共有範囲を必要なメンバーに限定する。
- Botトークンやサービス間認証の秘密情報をシートに保存しない。
- 認証情報や実環境の設定値をGitHubにコミットしない。
- GASの編集権限は信頼できる開発メンバーに限定する。
- アイデアやフィードバックの本文はDiscord側で管理する。

## 10. 接続テスト結果

実施日：2026-12-17

検証環境：

- GAS：KITCONNECT-db-check
- Google Sheets：KITCONNECT-dev-db

### 読み取りテスト

| テスト項目 | 結果 |
| --- | --- |
| スクリプトプロパティの取得 | PASS |
| スプレッドシートへの接続 | PASS |
| Ideasシートの取得 | PASS |
| Responsesシートの取得 | PASS |
| Settingsシートの取得 | PASS |
| カラム名の一致 | PASS |
| 正常終了 | PASS |

### 書き込みテスト

一時的なテストシートを使用して検証した。

| テスト項目 | 結果 |
| --- | --- |
| データの書き込み | PASS |
| データの読み戻し | PASS |
| 19桁のテストIDの完全一致 | PASS |
| 文字列型の維持 | PASS |
| テスト用シートの削除 | PASS |

テスト値：

1234567890123456789

読み戻したデータ型：string

### 検証範囲

今回の検証はデータベースへの基本的な接続、
読み取りおよび書き込みを対象とする。

共有開発用GAS（KITCONNECT-dev）からの接続確認、
実際のアイデア登録、回答集計、重複防止、
競合制御および途中失敗からの復旧については
バックエンド実装と合わせて検証する。

## 11. 今後の確認事項

- ステータスの保存値の確定
- 初回ポーリング時の取得位置
- データの重複登録防止
- 並行処理における競合制御
- 通知失敗時の再実行処理
- 共有開発用GASからの接続確認
- 本番環境の管理・権限設定
