# GAS検証用コード

## worker-receiver.gs

Cloudflare WorkersからGoogle Apps Scriptへの認証付き通信を
検証するためのHTTP受信コード。

対応Issue：#23（INF-3）

## 検証済みの処理

- HTTP POSTの受信
- HMAC-SHA256署名の検証
- 期限切れリクエストの拒否
- 操作種別の検証
- Discord IDの形式検証
- JSON形式での応答

## 対応する操作種別

- health_check
- interest
- venue_required
- venue_not_required

## 利用方法

1. 検証専用のGASプロジェクトを作成する。
2. worker-receiver.gsの内容を追加する。
3. スクリプトプロパティにINTERNAL_SHARED_SECRETを設定する。
4. Webアプリとしてデプロイする。
5. Workersに同一の共有秘密鍵とWebアプリURLを設定する。

## 検証結果

2026-12-18に実環境で3種類のDiscordボタン操作を検証し、
GASの正常終了およびDiscordへの成功通知を確認した。

ただし、GASの詳細ログによる操作種別の個別照合は未確認。

## 注意事項

- このコードは通信・認証検証専用である。
- 実際の業務処理やDBへの書き込みは行わない。
- 役員権限の確認および重複処理防止は未実装。
- 本番環境へそのままデプロイしない。
- 秘密鍵や実環境URLをGitHubにコミットしない。
- examples配下は通常のGASデプロイ対象外とする。
- 共有開発用GASへの統合は担当者間で調整する。
