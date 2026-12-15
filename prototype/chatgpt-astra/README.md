# 家族のいちにち｜フェーズ1

比較用の静的プロトタイプです。2026年12月14日（月）14:30（日本時間）に固定し、実際の個人設定や記録は読み込みません。通信なしで動作し、家電操作は画面内だけの仮操作です。

## 開き方

- ローカル：フォルダをそのまま保存し、index.html を開きます。ビルドやサーバーは不要です。
- GitHub Pages：[妊娠期・ダーク](https://sklab1221.github.io/info-panel/prototype/chatgpt-astra/?mock=1&theme=dark&mode=pregnancy&page=1) ／ [産後・ライト](https://sklab1221.github.io/info-panel/prototype/chatgpt-astra/?mock=1&theme=light&mode=postpartum&page=1) ／ [タイムライン](https://sklab1221.github.io/info-panel/prototype/chatgpt-astra/?mock=1&theme=light&mode=postpartum&page=2) ／ [体重](https://sklab1221.github.io/info-panel/prototype/chatgpt-astra/?mock=1&theme=dark&mode=postpartum&page=3)
- 1920×1200の横画面で確認してください。右上の月・太陽で配色、ハート・赤ちゃんのボタンでモードを変更できます。URLの theme は light または dark、mode は pregnancy または postpartum、page は 1〜3 です。
- 産後は左右スワイプ、上部のドットまたは左右キーで移動。60秒間無操作で詳細を閉じ、1ページ目に戻ります。妊娠期にはドットもほかのページも出しません。
- 予定、ゴミ出し、天気、妊娠期、室温、鉄道・バスの各行をタップして詳細を表示します。バスは時刻表のみ。右上の閉じるボタン、背景または Esc で閉じます。
- タイムラインの絵文字から時刻・種類・量を、日別グラフの期間ボタンから表示日数を確認できます。画面は端末のオフライン時も見本を保持し、切断後の経過分数を添えます。

## 仕様差の扱い

1. このフォルダはフェーズ1専用です。引数なしでも見本を開き、mock=1 でも同様に表示します。mock=0 は空画面です。実サービス・認証・同期・定時更新は実装しません。
2. 過去24時間の速報（授乳13回・おむつ15回）とタイムライン（8回・5回）は指定どおり独立した見本です。14日分しかないため、28日を選んでも欠測分をゼロで補いません。
3. バスは比較用の指定を優先し、5:30〜24:00 の範囲内で一定間隔に設定しました。平日は指定の次の3本に一致させ、土曜と日祝は別の仮ダイヤです。
4. ゴミ出しの14日分と12/29の例外は別表示です。今週の成長とアドバイスは仮の文章で、実用の助言ではありません。
5. 検索除外のメタタグを入れています。robots.txt は指定フォルダのみの変更なので参照用です。クローラーが参照するのはサイトのルートの robots.txt です。非公開を保証する仕組みではありません。

## 構成

このフォルダにフロントの index.html、style.css、mock.js、app.js と Chart.js 4.5.1（chart.umd.min.js、CHART-LICENSE.md）、robots.txt、本書を同梱しています。

将来の構成案は frontend/（画面）、apps-script/（データ取得・蓄積）、docs/（手順）です。今回は作成していません。
