# フェーズ7：鉄道運行情報・バス時刻表

この変更はソースのみです。GitHub Pagesの仮画面、Googleの公開範囲、Gmail、シート、既存トリガー、本番デプロイは変更していません。Googleウェブアプリは実行ユーザー「自分」、アクセス「自分のみ」を維持します。

## 鉄道運行情報

1. 本人がYahoo!乗換案内で京王線、京王井の頭線、JR山手線、副都心線の通知を有効化。Gmailで送信元 `alerts-transit@mail.yahoo.co.jp` のメールに、ご自身の「Yahoo!路線情報」ラベルが付くフィルタを作ります。実際のラベル名は非公開 `config` の `transit_gmail_label` に設定します。ラベルは検索文字列ではなく名前で直接参照します。
2. Apps Scriptへフェーズ7の更新を反映する際、[GmailApp.getUserLabelByName](https://developers.google.com/apps-script/reference/gmail/gmail-app#gmailappgetuserlabelbynamename) のための `https://mail.google.com/` 承認が必要です。Googleが提示する権限はメール全般に及びます。この実装は設定したラベルのスレッドだけを調べ、直近2日かつ対象送信元の未処理メールだけ本文を取得し、送信・削除・既読変更はしません。本文全体、宛名、広告は保存しません。権限を本人が確認・承認するまで実行しないでください。
3. 認可と非公開設定の確認後、スクリプト プロパティ `P7_TRANSIT_ENABLED=true` で取り込み開始。復旧ページ確認は別途 `P7_TRANSIT_SCRAPE_ENABLED=true` にしたときだけ有効です。いずれも設定されていなければ動作しません。既存の `tick` があれば再利用します。なければ、Googleの権限を確認・承認した本人がエディタで `installTickTrigger` を一度だけ実行し、トリガー一覧に `tick` が1件だけあることを確認します。フェーズ7専用のトリガーは作りません。復旧確認を無効のまま取り込みを開始すれば、ウェブ画面にメールの確認時刻が出ることを確認できます。時刻が出ない場合は、Apps Scriptの実行履歴で `tick` が動いているかと、Gmailに設定どおりのラベルがあるかを確認してください。路線色 `line_color` は路線名→色、別名 `transit_aliases` は路線名→文字列配列のJSONです。
4. `transit_lines` に路線の状態・事象・時刻・検証済みページURLと監視状態、`transit_mail_seen` にメッセージIDと受信時刻を保存します。台帳は非公開です。メール確認が10分止まったら全路線を「確認できません」と表示します。復旧確認は異常中の登録路線に限り、平常を2回確認して終了します。403または429で停止を挟み、ページが変わったり読めなかったりしても平常扱いにしません。Yahoo!の公開HTMLは平常表示だけを確認済みで、実際の異常表示と認可後のUrlFetchAppによる取得の確認は未実施です。

## バス時刻表

- 4系統（吉05・吉06・吉14・鷹66）の静的なダイヤのみで、接近・位置・バスの遅れは取得しません。現在時刻はJST。日曜・祝日は日祝、土曜は土曜、それ以外は平日です。特別ダイヤは非公開 `bus_overrides`（列：`date,day_type`）で上書きします。Googleの日本の祝日カレンダーを読めない構成では、祝日と年末年始を上書きに登録してください。
- 非公開 `bus_timetable` は [入力用テンプレート](bus_timetable_template.csv) の列を使用。時刻はプレーンテキストの `HH:mm`、深夜便も `24:10` のように営業日を基準に入力してください。吉05・吉06・吉14はユーザーが用意したデータを取り込むまでダミーです。小田急のサイトから自動で取り込む処理はありません。
- 鷹66は [ODPT 京王バス全線](https://ckan.odpt.org/dataset/keio_bus_all_lines) で本人が開発者登録し、静的GTFSを入手します。たとえばローカルで `python3 tools/import_gtfs --zip <静的GTFS.zip> --weekday <平日のYYYY-MM-DD> --saturday <土曜のYYYY-MM-DD> --holiday <日祝のYYYY-MM-DD> > private.csv`。乗り場・運行日・行先を公式時刻表と確認して、鷹66の行だけをシートに入れます。API取得の場合はODPTの確認済み静的配信URLを `--url` に渡し、キーは環境変数 `ODPT_ACCESS_TOKEN` のみ、公開ファイルやログに載せないでください。実データが揃った系統／ダイヤの該当ダミー行は削除し、混在させないでください。取得できるまではダミー表示を維持します。 [ODPTデータ利用・出典ガイドライン](https://developer.odpt.org/terms/data_basic_use_guideline.html) を参照。
- 通常の画面で路線・系統をタップし詳細を確認。バス詳細のHTTP入口は `GET ?action=bus_full&route=<系統>&dayType=<weekday|saturday|holiday>&k=<共有キー>`（ダイヤ種別は任意）。本人用画面はGoogleの内部呼び出しを利用します。

## 検証

`node --test tests/phase*.test.cjs`。公式の例ファイルを要求する任意テストは、設定しなければスキップします。設定画面や通知メールを用いた本番試験、ODPT実データ取得、Googleの再承認は未実施です。
