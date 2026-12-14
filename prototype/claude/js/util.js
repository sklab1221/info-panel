/* =========================================================
   共通の小道具(時刻はすべて Asia/Tokyo で扱う)
   ========================================================= */
(function () {
  'use strict';

  var JST_OFFSET = 9 * 3600000;
  var WD = '日月火水木金土';

  var U = {};

  // 現在時刻(仮データのときは固定時刻)
  U.clockFn = function () { return Date.now(); };
  U.now = function () { return U.clockFn(); };

  // ISO 8601 か 'YYYY-MM-DD'(JSTの0時とみなす)をミリ秒に
  U.ms = function (s) {
    if (s == null || s === '') return NaN;
    if (typeof s === 'number') return s;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + 'T00:00:00+09:00');
    return Date.parse(s);
  };

  // JST の各要素
  U.jst = function (ms) {
    var d = new Date(ms + JST_OFFSET);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(),
             h: d.getUTCHours(), mi: d.getUTCMinutes() };
  };
  U.pad = function (n) { return (n < 10 ? '0' : '') + n; };
  U.hm = function (ms) { var j = U.jst(ms); return j.h + ':' + U.pad(j.mi); };
  U.hhmm = function (ms) { var j = U.jst(ms); return U.pad(j.h) + ':' + U.pad(j.mi); };
  U.wd = function (ms) { return WD[U.jst(ms).w]; };
  U.md = function (ms) { var j = U.jst(ms); return j.m + '/' + j.d; };
  U.mdw = function (ms) { var j = U.jst(ms); return j.m + '/' + j.d + '(' + WD[j.w] + ')'; };
  U.dayKey = function (ms) { var j = U.jst(ms); return j.y + '-' + U.pad(j.m) + '-' + U.pad(j.d); };
  U.dayStart = function (ms) { return U.ms(U.dayKey(ms)); };
  // 今日・明日・昨日、それ以外は M/D(曜)
  U.relDay = function (ms, now) {
    var diff = Math.round((U.dayStart(ms) - U.dayStart(now)) / 86400000);
    if (diff === 0) return '今日';
    if (diff === 1) return '明日';
    if (diff === -1) return '昨日';
    return U.mdw(ms);
  };
  // 分 → 「n分」「n時間」「n日」
  U.age = function (min) {
    if (min < 60) return Math.max(1, Math.round(min)) + '分';
    if (min < 60 * 24) return Math.floor(min / 60) + '時間';
    return Math.floor(min / 1440) + '日';
  };
  // 分 → 「1時間05分」など
  U.dur = function (min) {
    min = Math.max(0, Math.round(min));
    var h = Math.floor(min / 60), m = min % 60;
    return h ? h + '時間' + (m ? U.pad(m) + '分' : '') : m + '分';
  };

  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  U.fmtInt = function (n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  U.signed = function (n, digits) {
    var v = digits ? Math.abs(n).toFixed(digits) : U.fmtInt(Math.abs(n));
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + v;
  };

  // 中身が変わったときだけ DOM を差し替える(差分描画)
  U.setHTML = function (el, html) {
    if (!el) return false;
    if (el.__html === html) return false;
    el.__html = html;
    el.innerHTML = html;
    return true;
  };

  // CSS変数の値を読む(グラフの色をテーマに合わせるため)
  U.css = function (name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  };

  // 天気コード(WMO)→ 絵文字と言葉
  U.weather = function (code) {
    if (code === 0) return ['☀️', '晴れ'];
    if (code === 1) return ['🌤️', '晴れ'];
    if (code === 2) return ['⛅', '晴れ時々曇り'];
    if (code === 3) return ['☁️', '曇り'];
    if (code === 45 || code === 48) return ['🌫️', '霧'];
    if (code >= 51 && code <= 57) return ['🌦️', '霧雨'];
    if (code >= 61 && code <= 67) return ['🌧️', '雨'];
    if (code >= 71 && code <= 77) return ['🌨️', '雪'];
    if (code >= 80 && code <= 82) return ['🌦️', 'にわか雨'];
    if (code >= 85 && code <= 86) return ['🌨️', 'にわか雪'];
    if (code >= 95) return ['⛈️', '雷雨'];
    return ['❔', '不明'];
  };

  // ごみの品目 → 絵文字(知らない品目は🗑️)
  var TRASH_ICON = {
    '燃やせるごみ': '🔥', 'ビン': '🍾', 'カン': '🥫', 'ペットボトル': '🧴', '古紙': '📰', '古布': '👕',
    '燃えないごみ': '🔩', '有害': '🔋', 'プラスチック': '♻️'
  };
  U.trashIcon = function (name) { return TRASH_ICON[name] || '🗑️'; };

  // タイムラインの種類
  U.KIND = {
    breast:    { emo: '🤱', label: '母乳', row: 'feed' },
    formula:   { emo: '🍼', label: 'ミルク', row: 'feed' },
    expressed: { emo: '🍼', label: '搾母乳', row: 'feed' },
    pumping:   { emo: '🫙', label: '搾乳', row: 'feed' },
    pee:       { emo: '💧', label: 'おしっこ', row: 'diaper' },
    poop:      { emo: '💩', label: 'うんち', row: 'diaper' },
    sleep:     { emo: '😴', label: '寝る', row: 'sleep' },
    wake:      { emo: '🌞', label: '起きる', row: 'sleep' }
  };

  window.U = U;
})();
