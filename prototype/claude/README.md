# おうちパネル プロトタイプ(フェーズ1・claude)

ビルド不要。`index.html` を開くだけで動きます(Chart.js は `vendor/` に同梱)。

## 開き方(URLの引数)

| 引数 | 値 | 説明 |
|---|---|---|
| `mock` | `1` | 仮データで表示(これがないと、トークン未設定の空の画面になります) |
| `theme` | `dark`(既定) / `light` | 配色 |
| `mode` | `pregnancy`(既定) / `postpartum` | 赤ちゃん領域のモード。`pregnancy` は1ページ目だけ |
| `page` | `1` / `2` / `3` | 最初に開くページ(`pregnancy` では常に1) |
| `demo` | `stale` | (任意)取得失敗が続いたときの見た目を再現 |

例: `index.html?mock=1&theme=light&mode=postpartum&page=2`

操作: 左右スワイプ(PCでは ← → キーかドラッグ)、ドットでページ移動。カード・室温・タイムラインの絵文字をタップで詳細。60秒操作がないと1ページ目へ戻ります。

## 構成

```
index.html          画面の骨組み(noindex)
css/style.css       見た目(ライト/ダークはCSS変数)
js/util.js          時刻(Asia/Tokyo)・書式などの共通処理
js/mock.js          仮データ(固定値・乱数なし。現在時刻は 2026-12-14 14:30)
js/timeline.js      過去24時間のタイムライン(ライブラリなし)
js/charts.js        日別グラフ・体重グラフ(Chart.js)
js/app.js           描画・スワイプ・詳細シート・トークンの受け取り
vendor/             Chart.js v4.6.3(MITライセンス)
robots.txt          巡回拒否(サイト最上位に置いたときだけ有効)
```

トークンと Apps Script の URL はコードに含めません。開始URLの `?k=...&api=...` で受け取り、localStorage に保存してアドレスから取り除きます(フェーズ2で接続)。
