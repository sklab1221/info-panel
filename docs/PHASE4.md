# フェーズ4：Nature Remo と本人限定の家電パネル

今回は Nature Remo の室温・湿度、照明、エアコン、テレビの操作のみ追加します。GitHub Pages の比較ページ、実機や実アカウントを使った操作、ぴよログ以降の設定は変更しません。

## 私用の設定

1. [Nature Home](https://home.nature.global/) でトークンを発行し、本人限定の Apps Script のスクリプトプロパティ `NATURE_REMO_TOKEN` に保存します。カレンダー用の認証には流用しません。トークンや実機IDは GitHub、チャット、端末URL、操作レスポンスに貼らないでください。
2. 非公開の `config` シートに `キー | 値` の形式で `remo_rooms` の行を1件だけ作ります。値はJSON配列。部屋と家電の `id` は表示・操作用の小文字英数字の別名で、すべて異なる値にします。`deviceId`・`applianceId`・`signalId` は公式APIの実IDを入力します。
3. 読み取りだけで対応を調べるには、手元で有効なトークンを一時的に読み込んで `GET https://api.nature.global/1/devices` と `GET https://api.nature.global/1/appliances` を呼びます（Authorization Bearer）。端末履歴に値を直接記入しないでください。家電の `device.id` が部屋に指定したRemoと一致することを確認します。モデルや公式API応答で確認できない家電・ボタンは出しません。

設定の形式だけを示す、動作しない架空例：

```json
[
  {
    "id": "room_a", "name": "部屋A", "deviceId": "fixture-device-a",
    "appliances": [
      {"id":"air_a","name":"空調","type":"ac","applianceId":"fixture-appliance-a"},
      {"id":"light_a","name":"照明","type":"light","applianceId":"fixture-appliance-b",
       "buttons":{"power":{"signalId":"fixture-signal-a"}}},
      {"id":"tv_a","name":"テレビ","type":"tv","applianceId":"fixture-appliance-c",
       "buttons":{"power":{"preset":"fixture-button"},"volumeUp":{"signalId":"fixture-signal-b"},"volumeDown":{"signalId":"fixture-signal-c"}}}
    ]
  }
]
```

- 照明とテレビは `power`（切替）・`powerOn`・`powerOff`、テレビはさらに `volumeUp`・`volumeDown` を設定可能。各ボタンには `preset`（GET appliances が返す `light.buttons` / `tv.buttons` の `name`）か `signalId`（同じ家電の学習登録済み信号）の片方を指定します。信号が個別オン／オフなのかトグルなのかは登録内容で確認してください。名前からは推測しません。
- エアコンの温度・風向等はモデルの `aircon.range.modes` に従います。操作は常に絶対値指定。温度と運転モードを押すと運転開始の信号を送ります。運転モードの変更で既存温度が無効の場合は新モードで許された最も近い温度を選びます。未確認の固有オプション・機種固有の動作は TODO（要実機確認）とし、推測で操作しません。表示されるのは直前のクラウド送信設定で、赤外線の実機応答は確認できません。

## 導入・操作

- 自己専用 Apps Script に `Remo.gs`、`RemoControls.gs`、HTML ファイル `Dashboard` を追加し、`Code.gs` を更新します。`appsscript.json` も更新し、`webapp.access` を `MYSELF` に固定します。既存の実行ユーザー「自分」とアクセス「自分のみ」を維持し、既存デプロイの新バージョンを選びます。今回 OAuth スコープは増やしていません。テスト用Googleカレンダー・既存トリガーは変更不要です。
- `/exec?action=dashboard` が製品用の入口です。まず `&mock=1` を付け、本人だけで画面・操作パネルを確認します。見本の操作は実機に送られません。製品画面は現在つながっている天気、予定、ごみ、部屋と家電だけを表示します。比較ページは変更しません。
- 実表示は既存 `API_SHARED_TOKEN` を画面のマスク付き入力欄に入れます。トークンは Apps Script の画面のセッション保存のみで、GitHub Pages の localStorage や別ホストへ送信しません。オプションでフラグメント（`#k=...`）や従来のクエリ入力に対応し、`google.script.history.replace` で取り込み直後にアドレスから除きます。ただしクエリには初回サーバーリクエストで残り得るため使わないでください。第三者ストレージを制限する端末では再入力が必要な場合があります。
- 本人限定デプロイのため、別のGoogleアカウントでログインした家庭用タブレットからは開けません。このプロジェクトには編集者用の取り込み・トリガー関数もあります。トークンはそれらの管理関数の代わりの権限境界ではないため、ウェブアプリの公開範囲を変更しないでください。最初に本人のブラウザで検証します。端末共用時の権限設計は別途決めてください。
- `GET ?action=state&k=…` には `sections.room` と `sections.remo` を追加。`POST` は `Content-Type: text/plain` にし、本文JSONで `k`、`action:"remo"`、`room`・`appliance` の別名、`command`、必要なら `value`（モード・温度の文字列）、操作ごとに一意の `requestId` を指定します。外部クライアントは Google 認証とレスポンスのリダイレクトへの対応が必要です。製品画面は同一プロジェクトの `google.script.run` で同じ認証・許可リストを使います。
- 読み取りは室温と家電一覧それぞれ60秒キャッシュ。取得できない時は同じ構成の直前データを保持し、画面に経過時間を示します。湿度がないときは省略します。センサーの測定時刻と取得時刻は別です。室温センサーが部分欠損した場合も有効な他室を維持します。
- Natureの[現行制限](https://developer.nature.global/)は30回／5分。読み取り・操作の合計を1分10回かつ5分30回に抑えます。ほかのアプリが同じNatureアカウントを使う分は本システムからは見えません。429は公式ヘッダーに従って以後の送信を停止し、赤外線の操作を自動再送しません。タイムアウトや5xxは結果不明。実機を確認してから利用者が再操作してください。
- 初回実機確認は、家電の前で操作前の状態を確認してから、所有者が意図したボタンを1つだけ押します。送信と実際の反応をそれぞれ確認してください。本フェーズの実装・検証では実トークン・実機を使っていません。

公式資料：[Nature OpenAPI](https://swagger.nature.global/swagger.json)、[Apps Script のクライアントAPI](https://developers.google.com/apps-script/guides/html/communication)、[URLの置換](https://developers.google.com/apps-script/guides/html/reference/history)。

Node.js 18 以上で `node --test tests/phase*.test.cjs`。Apps Script の実稼働確認には所有者のGoogleブラウザが必要です。
