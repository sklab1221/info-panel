/* =========================================================
   過去24時間のタイムライン(ライブラリを使わず HTML で描く)
   - 横軸: 24時間前 〜 いま(右端)
   - 行: 睡眠 / 授乳 / おむつ
   - 近い時刻の絵文字は行の中で上下にずらす
   ========================================================= */
(function () {
  'use strict';
  var U = window.U;
  var H = 3600000;
  var SPAN = 24 * H;
  var GAP_MIN = 52;          // これより近いと重なるので段をずらす(分)
  
  function pct(t, start) {
    var p = (t - start) / SPAN * 100;
    return Math.max(0, Math.min(100, p));
  }

  // 行の中で重なる記録は、上下にずらす(近い記録の集まりの中で、上・下・上…の順)
  function assignLevels(items) {
    var i = 0;
    while (i < items.length) {
      var j = i;
      while (j + 1 < items.length && items[j + 1].t - items[j].t < GAP_MIN * 60000) j++;
      for (var k = i; k <= j; k++) items[k].lv = i === j ? '' : ((k - i) % 2 ? 'down' : 'up');
      i = j + 1;
    }
  }

  // 「寝る」→次の「起きる」を帯にする。対にならないものは端を点線にして要確認
  function sleepBands(all, start, now) {
    var recs = all.filter(function (r) { return r.kind === 'sleep' || r.kind === 'wake'; });
    var bands = [];
    function nextAny(t) {
      for (var i = 0; i < all.length; i++) if (all[i].t > t) return all[i].t;
      return Math.min(t + 2 * H, now);
    }
    function prevAny(t) {
      for (var i = all.length - 1; i >= 0; i--) if (all[i].t < t) return all[i].t;
      return Math.max(t - 2 * H, start);
    }
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i], n = recs[i + 1];
      if (r.kind === 'sleep') {
        if (n && n.kind === 'wake') { bands.push({ a: r.t, b: n.t }); i++; }
        else { bands.push({ a: r.t, b: Math.min(nextAny(r.t), n ? n.t : Infinity), openR: true }); }
      } else {
        bands.push({ a: prevAny(r.t), b: r.t, openL: true });
      }
    }
    return bands;
  }

  window.renderTimeline = function (baby, now) {
    var start = now - SPAN;
    var raw = (baby && baby.timeline24h) || [];
    var all = raw.map(function (r, i) {
      return { i: i, t: U.ms(r.time), kind: r.kind, amountMl: r.amountMl, minutes: r.minutes };
    }).filter(function (r) {
      return U.KIND[r.kind] && r.t >= start && r.t <= now;
    }).sort(function (a, b) { return a.t - b.t; });

    var rows = { sleep: [], feed: [], diaper: [] };
    all.forEach(function (r) { rows[U.KIND[r.kind].row].push(r); });
    Object.keys(rows).forEach(function (k) { assignLevels(rows[k]); });

    var count = {
      sleep: rows.sleep.filter(function (r) { return r.kind === 'sleep'; }).length,
      feed: rows.feed.filter(function (r) { return r.kind !== 'pumping'; }).length,
      diaper: rows.diaper.length
    };

    function itemHTML(r) {
      var k = U.KIND[r.kind];
      return '<button type="button" class="tl-it ' + r.lv + '" style="left:' + pct(r.t, start).toFixed(3) + '%"' +
        ' data-tl="' + r.i + '" aria-label="' + U.esc(k.label + ' ' + U.hm(r.t)) + '">' +
        '<span class="emo">' + k.emo + '</span><span class="t">' + U.hhmm(r.t) + '</span></button>';
    }

    var bandHTML = sleepBands(all, start, now).map(function (b) {
      var l = pct(b.a, start), w = Math.max(0.6, pct(b.b, start) - l);
      var cls = 'tl-band' + (b.openR ? ' open-r' : '') + (b.openL ? ' open-l' : '');
      return '<div class="' + cls + '" style="left:' + l.toFixed(3) + '%;width:' + w.toFixed(3) + '%">' +
        (b.openR || b.openL ? '<span class="q">要確認</span>' : '') + '</div>';
    }).join('');

    function row(key, name, extra) {
      return '<div class="tl-row"><div class="tl-lab"><span>' + name + '</span><b>' + count[key] +
        '<small>回</small></b></div><div class="tl-lane">' + (extra || '') +
        rows[key].map(itemHTML).join('') + '</div></div>';
    }

    // 3時間ごとの目盛(時計の 0,3,6…時にそろえる)
    var ticks = '', grid = '';
    var t0 = U.dayStart(start);
    for (var t = t0; t <= now; t += 3 * H) {
      if (t <= start) continue;
      var j = U.jst(t), p = pct(t, start).toFixed(3);
      var isDay = j.h === 0;
      if (now - t > 45 * 60000) {   // 「いま」の表示と重ならないように
        ticks += '<span class="' + (isDay ? 'day' : '') + '" style="left:' + p + '%">' +
          (isDay ? U.md(t) + ' 0時' : j.h + '時') + '</span>';
      }
      grid += '<i class="' + (isDay ? 'day' : '') + '" style="left:' + p + '%"></i>';
    }
    ticks += '<span class="day" style="left:100%">いま ' + U.hm(now) + '</span>';
    grid += '<div class="tl-now" style="left:100%"></div>';

    var html =
      '<div class="tl">' +
        '<div class="tl-grid">' + grid + '</div>' +
        row('sleep', '睡眠', bandHTML) +
        row('feed', '授乳') +
        row('diaper', 'おむつ') +
        '<div class="tl-axis">' + ticks + '</div>' +
      '</div>' +
      '<div class="tl-legend">' +
        '<span><i class="emo">🤱</i>母乳</span><span><i class="emo">🍼</i>ミルク・搾母乳</span><span><i class="emo">🫙</i>搾乳</span>' +
        '<span><i class="emo">💧</i>おしっこ</span><span><i class="emo">💩</i>うんち</span>' +
        '<span><i class="emo">😴</i>寝る</span><span><i class="emo">🌞</i>起きる</span>' +
        '<span><i class="lg-band"></i>睡眠</span><span><i class="lg-band dash"></i>対にならない記録(要確認)</span>' +
        '<span class="muted">絵文字をタップで詳細</span>' +
      '</div>';
    return { html: html, items: all };
  };
})();
