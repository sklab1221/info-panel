/* =========================================================
   グラフ(Chart.js を同梱して使う)
   - 系列の色は CSS 変数から読み、テーマに合わせる
   - 蓄積が足りない日は 0 で描かず「データ蓄積中」と表示する
   - 作るのは1回だけ。以後は data を差し替えて update する
   ========================================================= */
(function () {
  'use strict';
  var U = window.U;
  var charts = {};
  var DAY = 86400000;

  function ink() {
    return {
      text: U.css('--ink'), text2: U.css('--ink-2'), text3: U.css('--ink-3'),
      grid: U.css('--grid'), axis: U.css('--axis'), card: U.css('--card'), card2: U.css('--card-2')
    };
  }

  // データ蓄積中の範囲に斜線とラベルを描く
  var accumPlugin = {
    id: 'accum',
    beforeDatasetsDraw: function (chart) {
      var gaps = chart.$accum || [];
      if (!gaps.length) return;
      var c = chart.ctx, a = chart.chartArea, x = chart.scales.x, col = ink();
      var step = x.getPixelForValue(1) - x.getPixelForValue(0);
      // 連続する欠けをまとめる
      var runs = [], s = null;
      for (var i = 0; i <= gaps.length; i++) {
        if (gaps[i] && s === null) s = i;
        if (!gaps[i] && s !== null) { runs.push([s, i - 1]); s = null; }
      }
      runs.forEach(function (r) {
        var l = Math.max(a.left, x.getPixelForValue(r[0]) - step / 2);
        var rr = Math.min(a.right, x.getPixelForValue(r[1]) + step / 2);
        var h = a.bottom - a.top;
        c.save();
        c.beginPath(); c.rect(l, a.top, rr - l, h); c.clip();
        c.fillStyle = col.card2;
        c.fillRect(l, a.top, rr - l, h);
        c.strokeStyle = col.grid; c.lineWidth = 2;
        c.beginPath();
        for (var k = l - h; k < rr; k += 16) { c.moveTo(k, a.bottom); c.lineTo(k + h, a.top); }
        c.stroke();
        c.restore();
        c.save();
        if (rr - l > 120) {
          c.fillStyle = col.text2; c.font = '600 17px ' + U.css('--font');
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText('データ蓄積中', (l + rr) / 2, (a.top + a.bottom) / 2);
        }
        c.restore();
      });
    }
  };

  // 体重の折れ線に、出生時・最低・最新だけ値を添える
  var weightLabelPlugin = {
    id: 'wlabels',
    afterDatasetsDraw: function (chart) {
      var labels = chart.$wlabels || [];
      var meta = chart.getDatasetMeta(0), c = chart.ctx, col = ink();
      c.save();
      c.font = '700 19px ' + U.css('--font');
      c.fillStyle = col.text;
      labels.forEach(function (lb) {
        var pt = meta.data[lb.i];
        if (!pt) return;
        c.textAlign = lb.align || 'center';
        c.textBaseline = lb.below ? 'top' : 'bottom';
        c.fillText(lb.text, pt.x + (lb.dx || 0), pt.y + (lb.below ? 14 : -14));
      });
      c.restore();
    }
  };

  function baseOptions(stacked, yTitleFmt) {
    var col = ink();
    var font = U.css('--font');
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 4, right: 4 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true, position: 'top', align: 'end',
          labels: { color: col.text2, boxWidth: 14, boxHeight: 14, useBorderRadius: true, borderRadius: 3,
                    font: { size: 17, family: font }, padding: 10 }
        },
        tooltip: {
          backgroundColor: col.text, titleColor: col.card, bodyColor: col.card,
          titleFont: { size: 18, family: font, weight: '700' }, bodyFont: { size: 17, family: font },
          padding: 10, cornerRadius: 10, boxPadding: 4,
          filter: function (it) { return it.raw != null; },
          callbacks: { label: function (it) { return ' ' + it.dataset.label + ' ' + yTitleFmt(it.raw); } }
        }
      },
      scales: {
        x: { stacked: stacked, grid: { display: false }, border: { color: col.axis },
             ticks: { color: col.text2, font: { size: 15, family: font }, maxRotation: 0, autoSkip: true, autoSkipPadding: 8 } },
        y: { stacked: stacked, beginAtZero: true, grid: { color: col.grid }, border: { display: false },
             ticks: { color: col.text2, font: { size: 15, family: font }, maxTicksLimit: 5, precision: 0 } }
      }
    };
  }

  function barDs(label, color, data) {
    return {
      label: label, data: data, backgroundColor: color,
      borderColor: U.css('--card'), borderWidth: { top: 2 }, borderSkipped: 'bottom',
      borderRadius: 4, barPercentage: 0.72, categoryPercentage: 0.9
    };
  }

  // 期間の日付を並べ、日別データと突き合わせる
  function series(daily, days, now) {
    var map = {};
    (daily || []).forEach(function (r) { map[r.date] = r; });
    var today = U.dayStart(now);
    var labels = [], rows = [], gaps = [];
    for (var i = days - 1; i >= 0; i--) {
      var t = today - i * DAY;
      var key = U.dayKey(t);
      labels.push(i === 0 ? '今日' : U.md(t));
      rows.push(map[key] || null);
      gaps.push(!map[key]);
    }
    return { labels: labels, rows: rows, gaps: gaps };
  }

  function pick(rows, key, fn) {
    return rows.map(function (r) { return r && r[key] != null ? (fn ? fn(r[key]) : r[key]) : null; });
  }

  var DEFS = {
    milk: { id: 'ch-milk', unit: 'ml', make: function (s) {
      return [barDs('ミルク', U.css('--s-formula'), pick(s.rows, 'formulaMl')),
              barDs('搾母乳', U.css('--s-expressed'), pick(s.rows, 'expressedMl'))]; } },
    breast: { id: 'ch-breast', unit: '分', make: function (s) {
      return [barDs('左', U.css('--s-breast'), pick(s.rows, 'breastLeftMin')),
              barDs('右', U.css('--s-breast-r'), pick(s.rows, 'breastRightMin'))]; } },
    feeds: { id: 'ch-feeds', unit: '回', make: function (s) {
      return [barDs('母乳', U.css('--s-breast'), pick(s.rows, 'feedBreast')),
              barDs('ミルク', U.css('--s-formula'), pick(s.rows, 'feedFormula')),
              barDs('搾母乳', U.css('--s-expressed'), pick(s.rows, 'feedExpressed'))]; } },
    diaper: { id: 'ch-diaper', unit: '回', make: function (s) {
      return [barDs('おしっこ', U.css('--s-pee'), pick(s.rows, 'pee')),
              barDs('うんち', U.css('--s-poop'), pick(s.rows, 'poop'))]; } },
    gap: { id: 'ch-gap', unit: '時間', single: true, make: function (s) {
      return [barDs('最長間隔', U.css('--s-gap'), pick(s.rows, 'longestGapMin', function (m) { return Math.round(m / 6) / 10; }))]; } }
  };

  window.Charts = {
    // 日別グラフを描く(初回は作成、以後は差し替え)
    updateDaily: function (baby, days, now) {
      if (typeof Chart === 'undefined') return;
      var s = series(baby && baby.daily, days, now);
      Object.keys(DEFS).forEach(function (k) {
        var def = DEFS[k];
        var ds = def.make(s);
        var ch = charts[k];
        if (!ch) {
          var el = document.getElementById(def.id);
          if (!el) return;
          var opt = baseOptions(!def.single, function (v) { return v + def.unit; });
          if (def.single) {
            opt.plugins.legend.display = false;
            opt.scales.y.ticks.precision = undefined;
          }
          opt.plugins.tooltip.callbacks.title = function (items) {
            var r = s.rows[items[0].dataIndex];
            return items[0].label + (r && r.partial ? '(途中)' : '');
          };
          ch = charts[k] = new Chart(el, { type: 'bar', data: { labels: s.labels, datasets: ds }, options: opt, plugins: [accumPlugin] });
        } else {
          ch.data.labels = s.labels;
          ch.data.datasets.forEach(function (d, i) { d.data = ds[i].data; });
          ch.options.plugins.tooltip.callbacks.title = function (items) {
            var r = s.rows[items[0].dataIndex];
            return items[0].label + (r && r.partial ? '(途中)' : '');
          };
        }
        ch.$accum = s.gaps;
        ch.update('none');
      });
    },

    // 体重の推移(出生時を起点に加える)
    updateWeight: function (baby) {
      if (typeof Chart === 'undefined' || !baby) return;
      var pts = [];
      var birth = baby.birth && baby.birth.date && baby.birth.weightG ? baby.birth : null;
      var t0 = birth ? U.ms(birth.date) : (baby.weights && baby.weights.length ? U.ms(baby.weights[0].date) : 0);
      if (birth) pts.push({ x: 0, y: birth.weightG, birth: true, date: birth.date });
      (baby.weights || []).forEach(function (w) {
        pts.push({ x: Math.round((U.ms(w.date) - t0) / DAY), y: Math.round(w.kg * 1000), date: w.date });
      });
      if (!pts.length) return;
      var minI = 0, lastI = pts.length - 1;
      pts.forEach(function (p, i) { if (p.y < pts[minI].y) minI = i; });
      var labels = [];
      if (birth) labels.push({ i: 0, text: '出生時 ' + U.fmtInt(pts[0].y) + 'g', align: 'left', dx: -6 });
      if (minI !== 0 && minI !== lastI) labels.push({ i: minI, text: '最低 ' + U.fmtInt(pts[minI].y) + 'g', below: true });
      labels.push({ i: lastI, text: U.fmtInt(pts[lastI].y) + 'g', align: 'right', dx: 8 });

      var col = ink(), font = U.css('--font'), color = U.css('--s-weight');
      var data = { datasets: [{
        label: '体重', data: pts, borderColor: color, backgroundColor: color, borderWidth: 3,
        pointRadius: pts.map(function (p) { return p.birth ? 8 : 7; }),
        pointBackgroundColor: pts.map(function (p) { return p.birth ? col.card : color; }),
        pointBorderColor: color, pointBorderWidth: 3, pointHoverRadius: 10, tension: 0
      }] };
      var maxX = pts[lastI].x;
      var maxY = Math.max.apply(null, pts.map(function (p) { return p.y; }));
      var opt = {
        responsive: true, maintainAspectRatio: false, animation: false,
        layout: { padding: { top: 34, right: 90, left: 8, bottom: 4 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: col.text, titleColor: col.card, bodyColor: col.card,
            titleFont: { size: 18, family: font, weight: '700' }, bodyFont: { size: 18, family: font },
            padding: 10, cornerRadius: 10, displayColors: false,
            callbacks: {
              title: function (it) { var p = it[0].raw; return U.mdw(U.ms(p.date)) + (p.birth ? ' 出生時' : ''); },
              label: function (it) { return U.fmtInt(it.raw.y) + 'g'; }
            }
          }
        },
        scales: {
          x: { type: 'linear', min: -0.5, max: maxX + 1, grid: { color: col.grid }, border: { color: col.axis },
               ticks: { stepSize: 2, color: col.text2, font: { size: 16, family: font },
                        callback: function (v) { return v < 0 ? '' : U.md(t0 + v * DAY); } } },
          y: { grid: { color: col.grid }, border: { display: false },
               suggestedMin: Math.floor((pts[minI].y - 70) / 50) * 50, suggestedMax: Math.ceil((maxY + 30) / 50) * 50,
               ticks: { color: col.text2, font: { size: 16, family: font }, maxTicksLimit: 6,
                        callback: function (v) { return U.fmtInt(v) + 'g'; } } }
        }
      };
      if (charts.weight) {
        charts.weight.data = data;
        charts.weight.$wlabels = labels;
        charts.weight.update('none');
        return;
      }
      var el = document.getElementById('ch-weight');
      if (!el) return;
      charts.weight = new Chart(el, { type: 'line', data: data, options: opt, plugins: [weightLabelPlugin] });
      charts.weight.$wlabels = labels;
      charts.weight.update('none');
    }
  };
})();
