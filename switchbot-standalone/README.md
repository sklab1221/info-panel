# SwitchBot プラグ専用 Apps Script

このフォルダを**既存の家庭用ダッシュボードとは別の空の Apps Script プロジェクト**へ追加します。家庭用ダッシュボードは「自分のみ」のままです。専用のWebアプリはGoogleにログインしていない相手からも到達できますが、専用キーなしでは機器の照会も操作もできません。Calendar、Gmail、Sheets、ぴよログのファイル・設定・鍵は登録しません。

1. [SwitchBot公式の手順](https://support.switch-bot.com/hc/ja/articles/12822710195351)に沿って、アプリの「プロフィール」→「設定」→「アプリバージョン」（「アプリについて」がある版ではその中）を10回タップし、開発者向けオプションでトークンとシークレットを確認します。これらはアカウントのAPI資格情報です。チャット、公開ソース、MacroDroidには貼りません。
2. 専用 Apps Script のプロジェクト設定 → スクリプト プロパティに `SWITCHBOT_TOKEN`、`SWITCHBOT_SECRET` を入力します。独立したランダムなキー（たとえば本人の端末で `openssl rand -hex 32`）を `SWITCHBOT_PLUG_API_TOKEN` に設定します。ダッシュボードのキーとは別にします。
3. SwitchBot アプリでタブレット充電用プラグを一意の名前にし、同じ名前をスクリプト プロパティ `SWITCHBOT_PLUG_DEVICE_NAME` に入力します。所有者がエディタで `bindPlugByExactName` を1回実行します。[公式の機器一覧](https://github.com/OpenWonderLabs/SwitchBotAPI#get-device-list)から完全一致する日本版のプラグが1件のときだけ、そのIDを `SWITCHBOT_PLUG_DEVICE_ID` に保存します。電源は操作しません。既知の正確な12桁の機器IDを直接設定しても構いません。Wi-FiのMACアドレスと同一とは限りません。
4. 専用アプリだけを「自分として実行」「全員（Googleログイン不要）」でデプロイし、`POST /exec`・Content-Type `text/plain`・本文 `{"action":"plug_status","k":"<プラグ専用キー>"}` で状態だけ確認します。Googleの [ContentService の結果取得のリダイレクト](https://developers.google.com/apps-script/guides/content#redirects) を追従します。URLにキーを付けず、応答JSONの `ok` と `state` を確認します。GETで操作も読み取りもできません。
5. 電源操作は既定で無効です。本人が実機操作に進む場合だけ `SWITCHBOT_PLUG_COMMANDS_ENABLED=true` を設定し、本文 `{"action":"plug","state":"on","k":"<プラグ専用キー>"}` または `off` を使います。同じ状態なら送信しません。命令の受付後だけ、電源状態を最大4回（おおむね5.5秒間、通信時間は別）読み取り、反映を確認します。MacroDroidのHTTPタイムアウトは余裕を見て30秒以上を目安にし、短い設定や自動再試行は避けます。確認保留・タイムアウトでは命令を再送せず、SwitchBotアプリで状態を確認してください。

MacroDroidで使うのは専用URLと専用キーのみ。40%未満でオン、90%以上でオフ、起動時40〜89%は何もしない設定にします。HTTP成功だけではなくJSONを確認し、不一致・通信失敗は内容を伏せて通知してください。テストは `node --test tests/phase6-standalone.test.cjs`。実機は操作しません。
