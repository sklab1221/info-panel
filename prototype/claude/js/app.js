/* =========================================================
   おうちパネル 本体(フェーズ1: 画面のプロトタイプ)
   - ?mock=1 で仮データを表示する
   - トークンと Apps Script の URL は、開始URLの ?k=...&api=... で受け取り、
     localStorage に保存してからアドレスから取り除く(コードには持たない)
   - トークンがなければ、データも操作もない空の画面にする
   ========================================================= */
(function () {
  'use strict';
  var U = window.U;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- URL の引数 ----------
  var params = new URLSearchParams(location.search);
  var isMock = params.get('mock') === '1';
  var mockMode = params.get('mode') === 'postpartum' ? 'postpartum' : 'pregnancy'; // 既定は妊娠期
  var demo = params.get('demo') || '';
  var startPage = Math.max(1, Math.min(3, parseInt(params.get('page') || '1', 10) || 1)) - 1;

  var LS_TOKEN = 'panel.k', LS_API = 'panel.api', LS_STATE = 'panel.lastState';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 保存できなくても動かす */ } }

  // 秘密の引数を保存して、アドレスから消す
  if (params.has('k') || params.has('api')) {
    var k = params.get('k'), api = params.get('api');
    if (k && k.length >= 32) lsSet(LS_TOKEN, k);
    // TODO(要確認): フェーズ2で Apps Script の公開URLの形を確認し、許可する先を絞る
    if (api && /^https:\/\/script\.google(usercontent)?\.com\//.test(api)) lsSet(LS_API, api);
    params.delete('k'); params.delete('api');
    var qs = params.toString();
    try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) {}
  }
  var token = lsGet(LS_TOKEN), apiUrl = lsGet(LS_API);

  if (isMock) U.clockFn = function () { return window.MOCK_NOW; };

  // ---------- 状態 ----------
  var state = null;
  var page = 0;
  var pageCount = 1;
  var chartDays = 14;
  var tlItems = [];
  var drawn = { daily: null, weight: null };   // グラフは中身が変わったときだけ描き直す
  var conn = { ok: true, lastOkAt: null };

  // ---------- ステージの拡縮(1920×1200 を画面に合わせる) ----------
  var stage = $('stage');
  var scale = 1;
  function fit() {
    scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1200);
    var x = (window.innerWidth - 1920 * scale) / 2, y = (window.innerHeight - 1200 * scale) / 2;
    stage.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  // ---------- 共通 ----------
  function sec(name) { return state && state.sections ? state.sections[name] : null; }
  function data(name) { var s = sec(name); return s && s.data ? s.data : null; }
  // 古い情報には「n分前の情報」と薄く添える。1時間以上なら赤
  function staleNote(s) {
    if (!s || s.status === 'ok') return '';
    var t = U.ms(s.updatedAt);
    if (isNaN(t)) return '<span class="stale is-long">⚠ 未取得</span>';
    var min = (U.now() - t) / 60000;
    return '<span class="stale' + (min >= 60 ? ' is-long' : '') + '">' + (min >= 60 ? '⚠ ' : '') + U.age(min) + '前の情報</span>';
  }

  // ---------- ヘッダー ----------
  function renderClock() {
    var now = U.now(), j = U.jst(now);
    U.setHTML($('clock-time'), U.pad(j.h) + ':' + U.pad(j.mi));
    U.setHTML($('clock-md'), j.m + '月' + j.d + '日');
    U.setHTML($('clock-wd'), j.y + '年 ' + U.wd(now) + '曜日');
  }

  function renderRooms() {
    var d = data('room');
    var icons = { 'リビング': '🛋️', '寝室': '🛏️' };
    var html = '';
    if (d && d.rooms) {
      html = d.rooms.map(function (r) {
        return '<span class="room"><span class="room-name"><i class="emo">' + (icons[r.name] || '🏠') + '</i> ' + U.esc(r.name) + '</span>' +
          '<span class="room-temp">' + r.temperature.toFixed(1) + '<small>℃</small></span>' +
          (r.humidity != null ? '<span class="room-hum">湿度 ' + Math.round(r.humidity) + '%</span>' : '') + '</span>';
      }).join('') + '<span class="room-more">' + (staleNote(sec('room')) || 'タップで家電 ›') + '</span>';
    }
    U.setHTML($('rooms'), html);
  }

  function renderConn() {
    var html;
    if (isMock) {
      html = '<div class="conn-st is-mock"><i class="dot-i"></i>仮データ</div><div class="conn-sub">' +
        U.hm(U.ms(state.generatedAt)) + ' 更新</div>';
    } else if (conn.ok) {
      html = '<div class="conn-st"><i class="dot-i"></i>接続中</div><div class="conn-sub">' +
        (conn.lastOkAt ? U.hm(conn.lastOkAt) + ' 更新' : '') + '</div>';
    } else {
      var min = conn.lastOkAt ? (U.now() - conn.lastOkAt) / 60000 : null;
      html = '<div class="conn-st is-err"><i class="dot-i"></i>⚠ 通信できません</div><div class="conn-sub">' +
        (min != null ? U.age(min) + '前の情報' : '前回の情報を表示中') + '</div>';
    }
    U.setHTML($('conn'), html);
  }

  // ---------- 1ページ目: 赤ちゃん(産後) ----------
  function elapsedBlock(label, emo, at, warnMin, alertMin, sub) {
    var now = U.now();
    var min = (now - at) / 60000;
    var lv = min >= alertMin ? 'alert' : min >= warnMin ? 'warn' : 'ok';
    var h = Math.floor(min / 60), m = Math.floor(min % 60);
    var big = h > 0 ? '<b>' + h + '</b><u>時間</u><b>' + U.pad(m) + '</b><u>分</u>' : '<b>' + m + '</b><u>分</u>';
    var pctv = Math.min(100, min / alertMin * 100);
    var badge = lv === 'alert' ? '<span class="chip crit">⚠ ' + U.dur(alertMin) + 'を超えています</span>'
              : lv === 'warn' ? '<span class="chip warn">⚠ ' + U.dur(warnMin) + 'を超えています</span>' : '';
    return '<div class="el lv-' + lv + '">' +
      '<div class="el-label"><i class="emo">' + emo + '</i>' + label + '</div>' +
      '<div class="el-big">' + big + '</div>' +
      '<div class="el-meter" title="目安 ' + U.dur(warnMin) + '"><i style="width:' + pctv.toFixed(1) + '%"></i></div>' +
      '<div class="el-sub">' + sub + badge + '</div></div>';
  }

  function lastKindLabel(b, at, kinds) {
    var tl = b.timeline24h || [];
    for (var i = tl.length - 1; i >= 0; i--) {
      if (kinds.indexOf(tl[i].kind) >= 0 && Math.abs(U.ms(tl[i].time) - at) < 60000) return U.KIND[tl[i].kind].label;
    }
    return '';
  }

  function renderBaby() {
    var el = $('baby-card');
    var s = sec('baby');
    var head = '<h2 class="card-h"><i class="emo h-icon">👶</i>赤ちゃん' + staleNote(s) + '</h2>';
    if (!s || s.status === 'error' && !s.data) {
      U.setHTML(el, head + '<div class="waiting"><i class="emo">🔧</i>ぴよログ未設定</div>');
      return;
    }
    var b = s.data;
    if (!b || !b.lastFeedingAt) {
      U.setHTML(el, head + '<div class="waiting"><i class="emo">📝</i>記録待ち<br><span class="muted">ぴよログの記録が始まると表示します</span></div>');
      return;
    }
    var th = b.thresholds || { feedingWarnMin: 180, feedingAlertMin: 240, diaperWarnMin: 240, diaperAlertMin: 300 };
    var fAt = U.ms(b.lastFeedingAt), dAt = U.ms(b.lastDiaperAt);
    var fKind = lastKindLabel(b, fAt, ['breast', 'formula', 'expressed']);
    var dKind = lastKindLabel(b, dAt, ['pee', 'poop']);
    var l = b.last24h || {};
    var html = head +
      elapsedBlock('前回の授乳から', '🍼', fAt, th.feedingWarnMin, th.feedingAlertMin,
        '<span>' + U.hm(fAt) + (fKind ? ' ' + fKind : '') + '</span><span class="muted">目安 ' + U.dur(th.feedingWarnMin) + '</span>') +
      (isNaN(dAt) ? '' : elapsedBlock('前回のおむつから', '🧷', dAt, th.diaperWarnMin, th.diaperAlertMin,
        '<span>' + U.hm(dAt) + (dKind ? ' ' + dKind : '') + '</span><span class="muted">目安 ' + U.dur(th.diaperWarnMin) + '</span>')) +
      '<div class="b24-title">過去24時間</div>' +
      '<div class="b24">' +
        '<div class="b24-cell"><div class="b24-lab">授乳</div><div class="b24-val">' + l.feedings + '<small>回</small></div></div>' +
        '<div class="b24-cell"><div class="b24-lab">おむつ</div><div class="b24-val">' + l.diapers + '<small>回</small></div>' +
          '<div class="b24-sub"><i class="emo">💧</i>' + l.pee + ' <i class="emo">💩</i>' + l.poop + '</div></div>' +
        '<div class="b24-cell"><div class="b24-lab">ミルク</div><div class="b24-val">' + l.formulaMl + '<small>ml</small></div></div>' +
      '</div>';
    U.setHTML(el, html);
  }

  // ---------- 1ページ目: 赤ちゃん(妊娠期) ----------
  function renderPregnancy() {
    var el = $('baby-card');
    var s = sec('pregnancy');
    var head = '<h2 class="card-h"><i class="emo h-icon">🤰</i>赤ちゃん<span class="chip">妊娠期</span>' + staleNote(s) + '</h2>';
    var p = s && s.data;
    if (!p) { U.setHTML(el, head + '<div class="waiting">出産予定日が未設定です</div>'); return; }
    var due = U.ms(p.dueDate);
    var dueTxt = (function () { var j = U.jst(due); return j.y + '年' + j.m + '月' + j.d + '日(' + U.wd(due) + ')'; })();
    var count = p.overdue
      ? '<div class="pg-big"><b style="font-size:84px">予定日を過ぎました</b></div>' +
        '<div class="pg-sub">予定日 ' + dueTxt + ' から <b>' + Math.abs(p.daysToDue) + '日</b></div>'
      : '<div class="pg-big"><span>あと</span><b>' + p.daysToDue + '</b><span>日</span></div>' +
        '<div class="pg-sub">あと <b>' + p.remainingWeeks + '週' + p.remainingDays + '日</b> ・ 予定日 ' + dueTxt + '</div>';
    var gw = p.gestationWeeks + p.gestationDays / 7;
    var c = p.content || {};
    var html = head +
      '<div class="pg-count"><div class="el-label">出産予定日まで</div>' + count + '</div>' +
      '<div class="pg-week"><div class="pg-week-v">' + p.gestationWeeks + '<small>週</small>' + p.gestationDays + '<small>日</small></div>' +
        '<span class="chip calm">妊娠' + p.gestationMonth + 'ヶ月</span></div>' +
      '<div class="pg-bar"><i style="width:' + Math.min(100, gw / 40 * 100).toFixed(1) + '%"></i></div>' +
      '<div class="pg-bar-lab"><span>0週</span><span>20週</span><span>40週(予定日)</span></div>' +
      '<button type="button" class="pg-text" data-sheet="pregnancy">' +
        '<h3><i class="emo">🌱</i>今週の赤ちゃん</h3><p>' + U.esc(c.growth || '今週の内容は準備中です') + '</p>' +
        '<h3><i class="emo">💡</i>今週のアドバイス</h3><p>' + U.esc(c.advice || '今週の内容は準備中です') + '</p>' +
        '<div class="more">タップで全文と前後の週 ›</div>' +
      '</button>' +
      '<p class="disclaimer">一般的な情報で、医療上の助言ではありません。気になる症状は医師や助産師に相談してください。</p>';
    U.setHTML(el, html);
  }

  // ---------- 1ページ目: 予定 ----------
  function sortedEvents() {
    var d = data('calendar');
    var evs = (d && d.events ? d.events.slice() : []);
    evs.sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return U.ms(a.start) - U.ms(b.start);
    });
    return evs;
  }
  function renderCalendar() {
    var now = U.now();
    var s = sec('calendar');
    var evs = sortedEvents();
    var head = '<h2 class="card-h"><i class="emo h-icon">🗓️</i>今日の予定' + staleNote(s) + '<span class="more">詳細 ›</span></h2>';
    var body;
    if (!s || !s.data) body = '<div class="empty-line">予定を取得できていません</div>';
    else if (!evs.length) body = '<div class="empty-line">今日の予定はありません</div>';
    else {
      var shown = evs.slice(0, 5);
      body = '<ul class="ev-list">' + shown.map(function (e) {
        var st = U.ms(e.start), en = U.ms(e.end);
        var past = !e.allDay && en <= now;
        var soon = !e.allDay && st > now && st - now <= 60 * 60000;
        var on = !e.allDay && st <= now && now < en;
        return '<li class="ev' + (past ? ' past' : '') + '">' +
          (e.allDay ? '<span class="ev-t allday"><span>終日</span></span>' : '<span class="ev-t">' + U.hm(st) + '</span>') +
          '<span class="ev-title">' + U.esc(e.title) + '</span>' +
          (soon ? '<span class="chip warn">あと' + U.dur((st - now) / 60000) + '</span>' : '') +
          (on ? '<span class="chip calm">いま</span>' : '') + '</li>';
      }).join('') + '</ul>' +
      (evs.length > 5 ? '<div class="ev-more">ほか ' + (evs.length - 5) + '件</div>' : '');
    }
    U.setHTML($('cal-card'), head + body);
  }

  // ---------- 1ページ目: ゴミ出し ----------
  function itemChips(items) {
    return '<div class="tr-items">' + items.map(function (n) {
      return '<span class="tr-item"><i class="emo">' + U.trashIcon(n) + '</i>' + U.esc(n) + '</span>';
    }).join('') + '</div>';
  }
  function windowText(a, b, now) {
    return U.relDay(a, now) + ' ' + U.hm(a) + ' 〜 ' + U.relDay(b, now) + ' ' + U.hm(b);
  }
  function renderTrash() {
    var now = U.now();
    var s = sec('trash'), d = data('trash');
    var el = $('trash-card');
    var head = '<h2 class="card-h"><i class="emo h-icon">🗑️</i>ゴミ出し' + staleNote(s) + '<span class="more">14日分 ›</span></h2>';
    if (!d) { el.classList.remove('is-open'); U.setHTML(el, head + '<div class="empty-line">市のデータ未設定</div>'); return; }
    var html = head;
    var open = !!(d.now && d.now.items);
    el.classList.toggle('is-open', open);
    if (open) {
      html += '<div class="tr-row tr-now"><div class="tr-lab">いま出せます</div>' +
        '<div class="tr-when">締切 ' + U.relDay(U.ms(d.now.end), now) + ' ' + U.hm(U.ms(d.now.end)) + '<span class="chip warn">⏰ あと' +
        U.dur((U.ms(d.now.end) - now) / 60000) + '</span></div>' + itemChips(d.now.items) + '</div>';
    } else {
      html += '<div class="tr-row"><div class="tr-lab">いま</div><div class="tr-now-none">出せる品目はありません</div></div>';
    }
    if (d.next) {
      var a = U.ms(d.next.start), b = U.ms(d.next.end);
      var until = (a - now) / 60000;
      html += '<div class="tr-row"><div class="tr-lab">次に出せる</div>' +
        '<div class="tr-when">' + windowText(a, b, now) +
        (until > 0 && until <= 180 ? '<span class="chip warn">あと' + U.dur(until) + 'で開始</span>' : '') + '</div>' +
        (d.next.noCollection ? '<div class="notice warn">⚠ 市の収集なし</div>' : itemChips(d.next.items || [])) + '</div>';
    }
    (d.notices || []).forEach(function (n) {
      html += '<div class="notice warn"><span>⚠</span><span>' + U.mdw(U.ms(n.date)) + ' ' + U.esc(n.text) + '</span></div>';
    });
    U.setHTML(el, html);
  }

  // ---------- 1ページ目: 運行情報 ----------
  function transitLines() {
    var d = data('transit');
    if (!d) return [];
    var now = U.now();
    var mailStale = !d.mailCheckedAt || (now - U.ms(d.mailCheckedAt)) >= 10 * 60000;
    return (d.lines || []).map(function (l) {
      // メール確認が10分以上止まっていたら、全路線を「確認できません」にする
      var st = mailStale ? 'unknown' : l.status;
      return { name: l.name, status: st, summary: l.summary, since: l.since, asOf: l.asOf,
               lastCheckedAt: l.lastCheckedAt, monitoring: l.monitoring };
    });
  }
  function renderTransit() {
    var now = U.now();
    var s = sec('transit'), d = data('transit');
    var head = '<h2 class="card-h"><i class="emo h-icon">🚃</i>運行情報' + staleNote(s) + '<span class="more">詳細 ›</span></h2>';
    if (!d) { U.setHTML($('transit-card'), head + '<div class="empty-line">確認できません</div>'); return; }
    var rows = transitLines().map(function (l) {
      if (l.status === 'abnormal') {
        var meta = [];
        if (l.since) meta.push('発生 ' + U.hm(U.ms(l.since)) + '頃');
        if (l.asOf) {
          var a = U.ms(l.asOf);
          meta.push((U.dayKey(a) === U.dayKey(now) ? '' : U.md(a) + ' ') + U.hm(a) + ' 現在');
        }
        return '<li class="ln bad"><div class="ln-row"><span class="ln-name">' + U.esc(l.name) + '</span>' +
          '<span class="ln-st">⚠ 異常あり</span></div>' +
          '<p class="ln-sum">' + U.esc(l.summary) + '</p><div class="ln-meta">' + meta.join(' ・ ') + '</div></li>';
      }
      if (l.status === 'normal') {
        return '<li class="ln ok"><div class="ln-row"><span class="ln-name">' + U.esc(l.name) + '</span><span class="ln-st">✓ 平常</span></div></li>';
      }
      return '<li class="ln unk"><div class="ln-row"><span class="ln-name">' + U.esc(l.name) + '</span><span class="ln-st">? 確認できません</span></div></li>';
    }).join('');
    var foot = d.mailCheckedAt ? 'メール確認 ' + U.hm(U.ms(d.mailCheckedAt)) : 'メール未確認';
    U.setHTML($('transit-card'), head + '<ul class="ln-list">' + rows + '</ul><div class="ln-foot">' + foot +
      ' ・ Yahoo!乗換案内の運行情報メールをもとに表示</div>');
  }

  // ---------- 1ページ目: 週間天気 ----------
  function renderWeather() {
    var now = U.now();
    var s = sec('weather'), d = data('weather');
    var el = $('weather-band');
    if (!d || !d.daily) { U.setHTML(el, '<div class="empty-line">天気を取得できていません</div>'); return; }
    var note = staleNote(s);
    var html = d.daily.slice(0, 7).map(function (w, i) {
      var t = U.ms(w.date), j = U.jst(t), wx = U.weather(w.code);
      var wd = U.wd(t);
      var wdHtml = j.w === 6 ? '<span class="sat">' + wd + '</span>' : j.w === 0 ? '<span class="sun">' + wd + '</span>' : wd;
      var lab = i === 0 ? '今日' : i === 1 ? '明日' : '';
      return '<div class="wx"><div class="wx-d' + (i === 0 ? ' today' : '') + '">' + (lab ? lab + ' ' : '') +
        j.m + '/' + j.d + '(' + wdHtml + ')</div>' +
        '<div class="wx-mid"><span class="wx-i emo" title="' + wx[1] + '">' + wx[0] + '</span>' +
        '<div class="wx-t"><b>' + Math.round(w.tmax) + '°</b><span>' + Math.round(w.tmin) + '°</span></div></div>' +
        '<div class="wx-p' + (w.pop >= 50 ? ' hi' : '') + '"><i class="emo">☂️</i> ' + w.pop + '%</div>' +
        (i === 0 && note ? '<div class="wx-stale">' + note + '</div>' : '') + '</div>';
    }).join('');
    U.setHTML(el, html);
  }

  // ---------- 2ページ目 ----------
  function renderPage2() {
    var now = U.now();
    var s = sec('baby'), b = s && s.data;
    var tl = window.renderTimeline(b, now);
    tlItems = tl.items;
    var exp = b && b.feedExpiresInDays != null
      ? '<span class="chip' + (b.feedExpiresInDays <= 14 ? ' warn' : '') + '">' + (b.feedExpiresInDays <= 14 ? '⚠ ' : '') +
        'ぴよログのURL期限 あと' + b.feedExpiresInDays + '日</span>' : '';
    U.setHTML($('tl-card'),
      '<div class="tl-head"><h2 class="card-h"><i class="emo h-icon">🕒</i>過去24時間</h2>' +
      '<span class="sub">' + U.mdw(now - 86400000) + ' ' + U.hm(now) + ' 〜 いま</span>' +
      '<div class="right">' + staleNote(s) + exp + '</div></div>' + tl.html);
    U.setHTML($('p2-stale'), staleNote(s));

    // 次の授乳の目安とAIの所見
    var hint = b && b.nextFeedingHint;
    var ai = data('aiNote');
    var aiFresh = ai && ai.text && (now - U.ms(ai.updatedAt)) <= 48 * 3600000;
    var html = '<div class="hint-top"><div class="hint-lab"><i class="emo">🍼</i>次の授乳の目安</div>';
    if (hint) {
      var at = U.ms(hint.at);
      html += '<div class="hint-val">' + U.hm(at) + '<small>頃(目安)</small></div></div>' +
        '<div class="hint-why">根拠: ' + U.esc(hint.basis) + '(' + U.dur(hint.medianGapMin) +
        ')+ 前回の授乳 ' + U.hm(U.ms(b.lastFeedingAt)) + '</div>';
    } else {
      html += '</div><div class="hint-why">データ蓄積中</div>';
    }
    if (aiFresh) {
      html += '<div class="ai"><div class="ai-lab"><i class="emo">📝</i>記録の傾向' +
        '<span class="ai-note">AIのまとめ・診断ではありません ・ ' +
        U.relDay(U.ms(ai.updatedAt), now) + ' ' + U.hm(U.ms(ai.updatedAt)) + '</span></div>' +
        '<div class="ai-text">' + U.esc(ai.text) + '</div></div>';
    }
    U.setHTML($('hint-cell'), html);
    var key = JSON.stringify(b && b.daily) + '|' + chartDays + '|' + U.dayKey(now);
    if (key !== drawn.daily) { drawn.daily = key; window.Charts.updateDaily(b, chartDays, now); }
  }

  // ---------- 3ページ目 ----------
  function renderPage3() {
    var s = sec('baby'), b = s && s.data;
    U.setHTML($('p3-stale'), staleNote(s));
    if (!b || !b.weight) {
      U.setHTML($('w-tiles'), '<div class="card w-tile"><div class="lab">体重</div><div class="sub">データ蓄積中</div></div>');
      return;
    }
    var w = b.weight, pd = w.perDayG || {};
    var birth = b.birth && b.birth.date && b.birth.weightG ? b.birth : null;
    function tile(lab, val, unit, sub, extra) {
      return '<div class="card w-tile' + (extra || '') + '"><div class="lab">' + lab + '</div><div class="val">' + val +
        '<small>' + unit + '</small></div><div class="sub">' + sub + '</div></div>';
    }
    var lastMs = U.ms(w.measuredOn);
    var tiles = tile('<i class="emo">⚖️</i> 最新の体重', U.fmtInt(w.latestKg * 1000), 'g', U.mdw(lastMs) + ' 測定 ・ 測定 ' + (b.weights || []).length + '回');
    if (birth && w.gainFromBirthG != null) {
      tiles += tile('出生時から', U.signed(w.gainFromBirthG), 'g', '出生時 ' + U.fmtInt(birth.weightG) + 'g(' + U.md(U.ms(birth.date)) + ')');
      tiles += tile('1日あたり <small>出生時から</small>', U.signed(pd.fromBirth, 1), 'g',
        Math.round((lastMs - U.ms(birth.date)) / 86400000) + '日間', ' group');
    }
    if (pd.fromMin != null && w.min) {
      tiles += tile('1日あたり <small>最低体重から</small>', U.signed(pd.fromMin, 1), 'g',
        '最低 ' + U.fmtInt(w.min.kg * 1000) + 'g(' + U.md(U.ms(w.min.date)) + ')から ' +
        Math.round((lastMs - U.ms(w.min.date)) / 86400000) + '日', ' group');
    }
    if (pd.fromPrev != null && w.prev) {
      tiles += tile('1日あたり <small>前回の測定から</small>', U.signed(pd.fromPrev, 1), 'g',
        '前回 ' + U.fmtInt(w.prev.kg * 1000) + 'g(' + U.md(U.ms(w.prev.date)) + ')から ' +
        Math.round((lastMs - U.ms(w.prev.date)) / 86400000) + '日', ' group');
    }
    U.setHTML($('w-tiles'), tiles);

    // 測定ごとの表(列 = 測定日)。増えた日は緑、減った日は赤
    var cols = [];
    if (birth) cols.push({ date: birth.date, g: birth.weightG, birth: true });
    (b.weights || []).forEach(function (x) { cols.push({ date: x.date, g: Math.round(x.kg * 1000), diff: x.diffG, per: x.perDayG }); });
    function cls(v, c, isLast) {
      var k = v == null ? (c ? 'birth' : '') : (v > 0 ? 'up' : v < 0 ? 'down' : '');
      return ' class="' + k + (isLast ? ' latest' : '') + '"';
    }
    var last = cols.length - 1;
    var html = '<table class="w-table">' +
      '<thead><tr><th>日付</th>' + cols.map(function (c, i) {
        return '<td' + (i === last ? ' class="latest"' : '') + '>' + U.mdw(U.ms(c.date)) + (c.birth ? ' 出生' : '') + '</td>';
      }).join('') + '</tr></thead><tbody>' +
      '<tr><th>体重</th>' + cols.map(function (c, i) {
        return '<td' + (i === last ? ' class="latest"' : '') + '>' + U.fmtInt(c.g) + 'g</td>';
      }).join('') + '</tr>' +
      '<tr><th>前回比</th>' + cols.map(function (c) {
        return '<td' + cls(c.diff, true, c === cols[last]) + '>' + (c.diff == null ? '—' : (c.diff > 0 ? '▲ ' : c.diff < 0 ? '▼ ' : '') + U.signed(c.diff) + 'g') + '</td>';
      }).join('') + '</tr>' +
      '<tr><th>1日あたり</th>' + cols.map(function (c) {
        return '<td' + cls(c.per, true, c === cols[last]) + '>' + (c.per == null ? '—' : U.signed(c.per, 1) + 'g') + '</td>';
      }).join('') + '</tr>' +
      '</tbody></table>';
    U.setHTML($('w-table'), '<h2 class="card-h" style="font-size:26px;margin-bottom:6px">測定ごとの増加</h2>' + html);
    var wkey = JSON.stringify([b.birth, b.weights]);
    if (wkey !== drawn.weight) { drawn.weight = wkey; window.Charts.updateWeight(b); }
  }

  // ---------- ページ切り替え ----------
  function renderDots() {
    var nav = $('dots');
    if (pageCount <= 1) { U.setHTML(nav, ''); return; }
    var html = '';
    for (var i = 0; i < pageCount; i++) {
      html += '<button type="button" data-goto="' + i + '" class="' + (i === page ? 'on' : '') + '" aria-label="' + (i + 1) + 'ページ目"><i></i></button>';
    }
    U.setHTML(nav, html);
  }
  function goPage(n) {
    page = Math.max(0, Math.min(pageCount - 1, n));
    $('track').style.transform = 'translateX(' + (-1880 * page) + 'px)';
    renderDots();
    hidePop();
  }

  // ---------- 全体の描画(変わった所だけ差し替わる) ----------
  function renderAll() {
    if (!state) return;
    var preg = state.babyMode === 'pregnancy';
    var newCount = preg ? 1 : 3;
    if (newCount !== pageCount) { pageCount = newCount; goPage(page); }
    document.querySelector('.page2').hidden = preg;
    document.querySelector('.page3').hidden = preg;
    renderClock();
    renderRooms();
    renderConn();
    if (preg) renderPregnancy(); else renderBaby();
    renderCalendar();
    renderTrash();
    renderTransit();
    renderWeather();
    if (!preg) { renderPage2(); renderPage3(); }
    renderDots();
    if (sheetName) renderSheet(sheetName);
  }

  // ---------- 詳細シート ----------
  var sheetName = null;
  function renderSheet(name) {
    var now = U.now();
    var title = '', body = '';
    if (name === 'calendar') {
      title = '🗓️ 今日の予定(全件)';
      var evs = sortedEvents();
      body = evs.length ? evs.map(function (e) {
        var t = e.allDay ? '終日' : U.hm(U.ms(e.start)) + ' 〜 ' + U.hm(U.ms(e.end));
        return '<div class="sh-row"><span class="k">' + t + '</span><span class="v">' + U.esc(e.title) +
          (e.location ? '<span class="d">📍 ' + U.esc(e.location) + '</span>' : '') + '</span></div>';
      }).join('') : '<p class="muted">今日の予定はありません</p>';
    } else if (name === 'trash') {
      title = '🗑️ ゴミ出し(14日分)';
      var d = data('trash') || {};
      body = '<div class="sh-sec"><h3>排出時間帯と出せる品目</h3>' + (d.upcoming || []).map(function (u) {
        var a = U.ms(u.start), b = U.ms(u.end);
        var k = U.mdw(a) + ' ' + U.hm(a) + ' 〜 ' + (U.dayKey(a) === U.dayKey(b) ? '' : U.mdw(b) + ' ') + U.hm(b);
        if (u.noCollection) return '<div class="sh-row nc"><span class="k">' + k + '</span><span class="v">⚠ 市の収集なし</span></div>';
        return '<div class="sh-row"><span class="k">' + k + '</span><span class="v">' +
          u.items.map(function (n) { return '<i class="emo">' + U.trashIcon(n) + '</i>' + U.esc(n); }).join('、') +
          (u.cityOnly && u.cityOnly.length ? '<span class="d">' + U.esc(u.cityOnly.join('・')) + ': 市は収集するが、マンションの時間帯では出せない</span>' : '') +
          (u.memo ? '<span class="d">📌 ' + U.esc(u.memo) + '</span>' : '') +
          '</span></div>';
      }).join('') + '</div>';
      if (d.notices && d.notices.length) {
        body += '<div class="sh-sec"><h3>例外日の注意</h3>' + d.notices.map(function (n) {
          return '<div class="sh-row nc"><span class="k">' + U.mdw(U.ms(n.date)) + '</span><span class="v">⚠ ' + U.esc(n.text) + '</span></div>';
        }).join('') + '</div>';
      }
      body += '<p class="sh-small">市の収集カレンダーと、マンションの排出時間帯を重ねて計算しています。</p>';
    } else if (name === 'transit') {
      title = '🚃 運行情報';
      var td = data('transit') || {};
      body = transitLines().map(function (l) {
        var st = l.status === 'abnormal' ? '⚠ 異常あり' : l.status === 'normal' ? '✓ 平常' : '? 確認できません';
        var det = [];
        if (l.summary && l.status !== 'normal') det.push(U.esc(l.summary));
        if (l.since) det.push('発生 ' + U.mdw(U.ms(l.since)) + ' ' + U.hm(U.ms(l.since)) + '頃');
        if (l.asOf) det.push(U.mdw(U.ms(l.asOf)) + ' ' + U.hm(U.ms(l.asOf)) + ' 現在の情報');
        det.push('最後に確認: ' + (l.lastCheckedAt ? U.hm(U.ms(l.lastCheckedAt)) : '—') + (l.monitoring ? '(監視中)' : ''));
        return '<div class="sh-row' + (l.status === 'abnormal' ? ' nc' : '') + '"><span class="k">' + U.esc(l.name) + '<br>' + st + '</span>' +
          '<span class="v">' + det.map(function (x, i) { return i === 0 && l.summary && l.status !== 'normal' ? x : '<span class="d">' + x + '</span>'; }).join('') + '</span></div>';
      }).join('') +
      '<p class="sh-small">最後にメールを確認した時刻: ' + (td.mailCheckedAt ? U.hm(U.ms(td.mailCheckedAt)) : '—') +
      '。メールの確認が10分以上止まると、全路線を「確認できません」にします。</p>';
    } else if (name === 'weather') {
      title = '☀️ 時間別の天気(今日・明日)';
      var wd = data('weather') || {};
      var hrs = (wd.hourly || []).filter(function (h) {
        var t = U.ms(h.time); return t > now - 3600000 && U.jst(t).h % 3 === 0;
      }).slice(0, 11);
      body = '<div class="hourly">' + hrs.map(function (h) {
        var t = U.ms(h.time), j = U.jst(t), wx = U.weather(h.code);
        return '<div><div class="h' + (j.h === 0 ? ' day' : '') + '">' + (j.h === 0 ? U.md(t) + ' ' : '') + j.h + '時</div>' +
          '<div class="i emo">' + wx[0] + '</div><div class="t">' + h.temp + '°</div><div class="p">☂️ ' + h.pop + '%</div></div>';
      }).join('') + '</div>';
      body += '<div class="sh-sec" style="margin-top:22px"><h3>週間</h3>' + (wd.daily || []).map(function (w) {
        var wx = U.weather(w.code);
        return '<div class="sh-row"><span class="k">' + U.mdw(U.ms(w.date)) + '</span><span class="v"><i class="emo">' + wx[0] + '</i> ' + wx[1] +
          ' ・ 最高 ' + w.tmax + '° / 最低 ' + w.tmin + '° ・ 降水 ' + w.pop + '%</span></div>';
      }).join('') + '</div>';
    } else if (name === 'remo') {
      title = '🏠 家電の操作';
      var rd = data('remo') || {};
      var rooms = (data('room') || {}).rooms || [];
      body = '<div class="remo">' + (rd.rooms || []).map(function (r) {
        var rr = rooms.filter(function (x) { return x.name === r.name; })[0];
        return '<div class="remo-room"><h3>' + U.esc(r.name) + (rr ? '<small>' + rr.temperature.toFixed(1) + '℃' +
          (rr.humidity != null ? ' ・ 湿度 ' + rr.humidity + '%' : '') + '</small>' : '') + '</h3>' +
          r.appliances.map(function (a) {
            var st = a.state && a.type === 'AC' ? (a.state.power ? { warm: '暖房', cool: '冷房', dry: '除湿' }[a.state.mode] + ' ' + a.state.temp + '℃' : '停止中') : '';
            var icon = { AC: '❄️', LIGHT: '💡', TV: '📺' }[a.type] || '🔌';
            return '<div class="ap"><div class="ap-h"><i class="emo">' + icon + '</i>' + U.esc(a.name) + '<span class="st">' + st + '</span></div>' +
              '<div class="ap-btns">' + a.buttons.map(function (bt) {
                return '<button type="button" data-cmd="' + U.esc(a.id + '|' + bt.key) + '" data-label="' + U.esc(r.name + 'の' + a.name + ': ' + bt.label) + '">' + U.esc(bt.label) + '</button>';
              }).join('') + '</div></div>';
          }).join('') + '</div>';
      }).join('') + '</div>';
    } else if (name === 'pregnancy') {
      title = '🌱 今週の赤ちゃんとアドバイス';
      var p = data('pregnancy') || {}, c = p.content || {};
      function wk(label, x) {
        if (!x) return '';
        return '<div class="sh-sec pg-full"><h3>' + label + '(' + x.week + '週)</h3>' +
          '<div class="wk">赤ちゃんの成長</div><p>' + U.esc(x.growth || '今週の内容は準備中です') + '</p>' +
          '<div class="wk">アドバイス</div><p>' + U.esc(x.advice || '今週の内容は準備中です') + '</p></div>';
      }
      body = wk('今週', { week: p.gestationWeeks, growth: c.growth, advice: c.advice }) + wk('前の週', c.prev) + wk('次の週', c.next) +
        (c.sourceNote ? '<p class="sh-small">出典: ' + U.esc(c.sourceNote) + '</p>' : '') +
        '<p class="sh-small">一般的な情報で、医療上の助言ではありません。気になる症状は医師や助産師に相談してください。</p>';
    }
    U.setHTML($('sheet-title'), title);
    U.setHTML($('sheet-body'), body);
  }
  function openSheet(name) {
    sheetName = name;
    hidePop();
    renderSheet(name);
    $('sheet-bg').hidden = false;
    $('sheet').hidden = false;
    $('sheet-body').scrollTop = 0;
    requestAnimationFrame(function () { $('sheet').classList.add('open'); });
  }
  function closeSheet() {
    if (!sheetName) return;
    sheetName = null;
    $('sheet').classList.remove('open');
    $('sheet-bg').hidden = true;
    setTimeout(function () { if (!sheetName) $('sheet').hidden = true; }, 260);
  }

  // ---------- 吹き出し・通知 ----------
  function showPop(btn, it) {
    var k = U.KIND[it.kind];
    var lines = '<b>' + k.emo + ' ' + k.label + '</b><br>' + U.mdw(it.t) + ' ' + U.hm(it.t);
    if (it.amountMl != null) lines += '<br>量 ' + it.amountMl + 'ml';
    if (it.minutes != null) lines += '<br>授乳時間 ' + it.minutes + '分';
    var pop = $('pop');
    pop.innerHTML = lines;
    var r = btn.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    var x = (r.left + r.width / 2 - sr.left) / scale, y = (r.top - sr.top) / scale - 8;
    pop.style.left = Math.max(140, Math.min(1780, x)) + 'px';
    pop.style.top = y + 'px';
    pop.hidden = false;
    var prev = stage.querySelector('.tl-it.sel');
    if (prev) prev.classList.remove('sel');
    btn.classList.add('sel');
  }
  function hidePop() {
    $('pop').hidden = true;
    var prev = stage.querySelector('.tl-it.sel');
    if (prev) prev.classList.remove('sel');
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  // ---------- 家電の操作 ----------
  function sendCommand(cmd, label) {
    if (isMock) { toast('(仮)' + label + ' を送信しました'); return; }
    if (!token || !apiUrl) return;
    // TODO(要確認): フェーズ4で Apps Script 側の受け口(POST・text/plain の JSON)に合わせる
    var p = cmd.split('|');
    fetch(apiUrl, {
      method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'remo', k: token, applianceId: p[0], button: p[1] })
    }).then(function (r) { return r.json(); })
      .then(function (js) { toast(js && js.ok ? label + ' を送信しました' : '⚠ 送信できませんでした'); })
      .catch(function () { toast('⚠ 送信できませんでした'); });
  }

  // ---------- 操作(タップ・スワイプ) ----------
  var drag = null, suppressClick = false;
  var vp = $('viewport'), track = $('track');
  vp.addEventListener('pointerdown', function (e) {
    if (pageCount <= 1) return;
    drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = (e.clientX - drag.x) / scale, dy = (e.clientY - drag.y) / scale;
    if (!drag.moved && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) { drag.moved = true; track.classList.add('dragging'); hidePop(); }
    if (drag.moved) {
      var edge = (page === 0 && dx > 0) || (page === pageCount - 1 && dx < 0) ? 0.3 : 1; // 端では重く
      track.style.transform = 'translateX(' + (-1880 * page + dx * edge) + 'px)';
    }
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    track.classList.remove('dragging');
    if (drag.moved) {
      var dx = (e.clientX - drag.x) / scale;
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 50);
      goPage(dx < -160 ? page + 1 : dx > 160 ? page - 1 : page);
    }
    drag = null;
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  stage.addEventListener('click', function (e) {
    if (suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
    var t = e.target;
    var el;
    if ((el = t.closest('[data-close]')) || t === $('sheet-bg')) { closeSheet(); return; }
    if ((el = t.closest('[data-cmd]'))) { sendCommand(el.getAttribute('data-cmd'), el.getAttribute('data-label')); return; }
    if ((el = t.closest('[data-goto]'))) { goPage(parseInt(el.getAttribute('data-goto'), 10)); return; }
    if ((el = t.closest('[data-days]'))) {
      chartDays = parseInt(el.getAttribute('data-days'), 10);
      Array.prototype.forEach.call(document.querySelectorAll('[data-days]'), function (b) { b.classList.toggle('on', b === el); });
      drawn.daily = null;
      renderPage2();
      return;
    }
    if ((el = t.closest('[data-tl]'))) {
      var idx = parseInt(el.getAttribute('data-tl'), 10);
      var it = tlItems.filter(function (x) { return x.i === idx; })[0];
      if (it) { if (!$('pop').hidden && el.classList.contains('sel')) hidePop(); else showPop(el, it); }
      return;
    }
    if (!state) return;
    if ((el = t.closest('[data-sheet]')) && !t.closest('#sheet')) { openSheet(el.getAttribute('data-sheet')); return; }
    if (!t.closest('#pop')) hidePop();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight') goPage(page + 1);
    else if (e.key === 'ArrowLeft') goPage(page - 1);
    else if (e.key === 'Escape') { closeSheet(); hidePop(); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('role') === 'button') e.target.click();
  });

  // 60秒操作がなければ1ページ目に戻る
  var idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { closeSheet(); hidePop(); goPage(0); }, 60000);
  }
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, resetIdle, true); });

  // 毎日午前4時(JST)に再読み込みする(長時間動かしてもメモリを増やさないため)
  (function scheduleReload() {
    var n = Date.now(), j = U.jst(n);
    var next = U.dayStart(n) + 4 * 3600000;
    if (next <= n) next += 86400000;
    setTimeout(function () { location.reload(); }, next - n);
  })();

  // ---------- データの読み込み ----------
  function applyState(st) {
    state = st;
    renderAll();
  }
  function fetchState() {
    // TODO(要確認): フェーズ2で Apps Script の応答(ContentService の JSON)と突き合わせる
    var url = apiUrl + (apiUrl.indexOf('?') >= 0 ? '&' : '?') + 'action=state&k=' + encodeURIComponent(token);
    fetch(url, { redirect: 'follow', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (js) {
        if (!js || !js.sections) throw new Error('bad');
        conn.ok = true; conn.lastOkAt = Date.now();
        lsSet(LS_STATE, JSON.stringify(js));
        applyState(js);
      })
      .catch(function () { conn.ok = false; renderConn(); });
  }

  function start() {
    if (isMock) {
      applyState(window.buildMockState(mockMode, demo));
    } else if (token && apiUrl) {
      var cached = lsGet(LS_STATE);
      if (cached) { try { conn.ok = false; applyState(JSON.parse(cached)); } catch (e) {} }
      fetchState();
      setInterval(fetchState, 60000);
    } else {
      // トークンがなければ何も出さない
      $('empty').hidden = false;
      return;
    }
    goPage(state && state.babyMode === 'pregnancy' ? 0 : startPage);
    resetIdle();
    // 時刻に依存する表示(時計・経過時間など)を更新する。変わった所だけ差し替わる
    setInterval(function () { renderAll(); }, isMock ? 60000 : 15000);
  }
  start();
})();
