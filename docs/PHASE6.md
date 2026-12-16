# フェーズ6：タブレット充電用 SwitchBot プラグ

> **旧方式の参考資料です。** 本人限定ダッシュボードの統合型GETを、現在のMacroDroid運用には使いません。通常の操作と停止手順は [運用ガイド](OPERATIONS.md)、設定の詳細は [プラグ専用プロジェクト](../switchbot-standalone/README.md) を参照してください。

対象は SwitchBot プラグミニ日本版（W2001400系、Wi-Fi）の明示的なオン／オフです。トグル、毎分の監視、新しいトリガー、画面からのプラグ操作は追加していません。既存の本番デプロイと公開範囲は変更しません。

## Apps Script の設定

1. 既存 Apps Script に `SwitchBot.gs` を追加し、`Code.gs` を更新します。非公開スプレッドシートの `config`（`キー | 値`）に `switchbot_plug_device_id` を1行追加し、SwitchBotの機器IDを入力します。IDは **プレーンテキストで12桁の16進数**（先頭のゼロを保存、コロンやハイフンなし）。対象のIDはアプリの機器情報（表示名は版により要確認）、または [公式APIの機器一覧](https://github.com/OpenWonderLabs/SwitchBotAPI#get-device-list)を本人の環境で読み取って確認します。別の機器を誤登録しないでください。
2. Apps Script のプロジェクト設定 → スクリプト プロパティで `SWITCHBOT_TOKEN` と `SWITCHBOT_SECRET` を登録します。[公式の取得・署名手順](https://github.com/OpenWonderLabs/SwitchBotAPI#getting-started)を参照してください。別に `SWITCHBOT_PLUG_API_TOKEN` を作ります。たとえば本人の端末で `openssl rand -hex 32` を実行します。従来の `API_SHARED_TOKEN` は絶対に流用しません。この専用キーではプラグ以外のAPIにアクセスできません。
3. Apps Scriptは **実行ユーザー：自分、アクセス：自分のみ** を維持し、本人だけで新バージョンを確認します。コマンドは既定で無効です。まず専用キーで下記 `plug_status` の読み取りだけを確認し、SwitchBotアプリの表示と一致することを確かめます。実際に操作を開始するときに限り、本人が `SWITCHBOT_PLUG_COMMANDS_ENABLED` を小文字 `true` に設定します。停止するには削除するか `false` に戻します。ステータス確認と機器操作は別です。
4. **アカウントの制約**：別アカウントのタブレットや未ログインの Fully Kiosk Browser（Android WebView）は「自分のみ」にアクセスできません。WebViewやChromeのログインが、MacroDroidのHTTPリクエストにも共有されるとは想定しないでください。通常の匿名リクエストでは、専用キーが正しくてもGoogleのログイン画面が返り、操作できません。ここで既存アプリのアクセス範囲を広げたり、GoogleのCookieをコピーしたりしないでください。本人限定のまま無人実行する方法を確認できるまでは、自動化を有効にしないでください。別途プラグだけの入口が必要なら、認証方式と公開範囲を本人と相談してから分離します。

## 入口と応答

- 読み取り専用: `GET /exec?action=plug_status&k=<プラグ専用キー>`。要求前後の電源はSwitchBot v1.1の `/status` の応答から確認します。日本版の機種別表に省略のある `body.power` は [公式旧版の項目](https://github.com/OpenWonderLabs/SwitchBotAPI/blob/main/README-v1.0.md#get-device-status)と [v1.1日本版の公開応答例](https://github.com/OpenWonderLabs/SwitchBotAPI/issues/379)に基づき、`on`／`off` 以外は不明とします。対象機種は [Plug Mini (JP)](https://github.com/OpenWonderLabs/SwitchBotAPI/blob/main/devices/plugs-switches/plug-mini-jp.md) のみです。
- 推奨: `POST /exec`、本文は `Content-Type: text/plain` のJSON `{"action":"plug","state":"on","k":"<プラグ専用キー>"}`（停止は `"off"`）。キーはURLに付けません。
- GET互換: `GET /exec?action=plug&state=on&k=<プラグ専用キー>`（停止は `state=off`）。**電源が変わるURLです。** ブラウザで開く、共有する、QRにする、プレビューを生成する、履歴やアクセスログに残す、という扱いはしないでください。URLを知る認証済みの相手は後から再利用でき、連打制限は再利用の完全な防止にはなりません。POSTのみで運用できる場合は `SWITCHBOT_PLUG_DISABLE_GET=true` でGET操作を無効にします。読み取り専用GETは引き続き使えますが、そのキーも履歴・ログに残さないでください。
- 応答例: `{"ok":true,"state":"on","commandSent":true}`。すでに要求状態なら操作せず `commandSent:false`。操作後に状態が一致しない、または通信結果が確定できない場合は `ok:false` と `outcome:"unconfirmed"`。このとき **コマンドは再送せず**、SwitchBotアプリで現状を確認してください。サーバー側は同時操作を排除し、コマンド送信前に60秒の連打防止を記録します。応答に鍵や機器ID、ベンダーの生ログは含めません。
- クライアントは [Content Service の結果取得リダイレクト](https://developers.google.com/apps-script/guides/content#redirects) を追従し、HTTP 200だけで成功と判定せずJSONの `ok` と `state` を確認します。ログイン画面、HTML、不正JSON、通信失敗も失敗扱いです。初回の操作リクエストを再試行しないでください。キーや本文を実行ログ、マクロバックアップ、スクリーンショット、通知、GitHub、チャットへ出さないでください。漏えい時は専用キーを作り直します。SwitchBotの鍵も漏えいしたときはアプリ側で再発行し、プロパティを更新します。

## MacroDroid の設定（アクセスできることを確認後）

[MacroDroid公式](https://macrodroid.com/)のバッテリー残量トリガーとHTTPリクエストを使います。日本語表示名、HTTP応答の保存とリダイレクト設定、端末による起動条件はアプリ版で要確認です。

| 発火条件 | 送信する状態 |
| --- | --- |
| 残量が40%未満になった（「下回る」指定なら40%。「以下」指定しかなければ39%） | `on` |
| 残量が90%以上になった（「上回る」指定なら89%） | `off` |
| 端末起動時、ネットワーク接続を一定時間待った後に残量を再取得 | 39%以下なら `on`、90%以上なら `off`、40〜89%は何もしない |

- 実際の送信処理は1つにまとめ、単一実行に制限します。成功は `ok === true` かつ `state` が要求どおりの場合だけ。失敗・確認保留・ログイン画面では、操作方向と短い理由だけを端末に通知し、自動再送しません。端末側で正確なJSON判定ができることを試験できなければ、有効化しません。
- まず通知だけのテストで40%・90%の境界、起動時の中間帯、失敗時の通知を確認。後で実機を試す場合はタブレット充電器専用のプラグで、本人立ち会いのもと一度ずつ確認してください。停電復帰後、バッテリー切れ、Wi-Fi断の際に自動で戻ることは保証しません。
- ローカル検証: `node --test tests/phase6.test.cjs`。全APIをモックし、実機通信は行いません。
