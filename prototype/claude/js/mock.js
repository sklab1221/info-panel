/* =========================================================
   仮データ(?mock=1 のときだけ使う)
   - 比較用の共通データ。値は変えない
   - 乱数は使わず、毎回同じ値を返す
   - 形は本番の state と同じ(generatedAt / babyMode / sections)
   ========================================================= */
(function () {
  'use strict';

  // 現在時刻は 2026-12-14 14:30(JST)で固定
  var NOW_ISO = '2026-12-14T14:30:00+09:00';
  var NOW = Date.parse(NOW_ISO);

  // "12-13 15:40" のような JST の短い表記を ISO 8601 に直す
  function at(s) {
    var p = s.split(' ');
    return '2026-' + p[0] + 'T' + p[1] + ':00+09:00';
  }
  function minsAgo(m) {
    return new Date(NOW - m * 60000).toISOString();
  }
  function ok(data, ageMin) {
    return { status: 'ok', updatedAt: minsAgo(ageMin || 0), data: data };
  }

  // ---------- 天気 ----------
  // 天気コードは Open-Meteo(WMO)の番号
  var daily = [
    { date: '2026-12-14', code: 0,  tmax: 12, tmin: 3, pop: 10 },
    { date: '2026-12-15', code: 2,  tmax: 11, tmin: 4, pop: 20 },
    { date: '2026-12-16', code: 3,  tmax: 9,  tmin: 5, pop: 40 },
    { date: '2026-12-17', code: 63, tmax: 8,  tmin: 6, pop: 80 },
    { date: '2026-12-18', code: 3,  tmax: 10, tmin: 4, pop: 30 },
    { date: '2026-12-19', code: 1,  tmax: 11, tmin: 2, pop: 10 },
    { date: '2026-12-20', code: 0,  tmax: 12, tmin: 3, pop: 0 }
  ];
  // 時間別(今日と明日)。式で決める固定値
  var hourly = [];
  for (var d = 0; d < 2; d++) {
    for (var h = 0; h < 24; h++) {
      var base = d === 0 ? daily[0] : daily[1];
      // 最低は朝5時ごろ、最高は14時ごろになる単純な曲線
      var k = Math.cos(((h - 14) / 24) * Math.PI * 2);
      var temp = Math.round((base.tmin + (base.tmax - base.tmin) * (k + 1) / 2) * 10) / 10;
      var code = d === 0 ? (h < 18 ? 0 : 1) : (h < 9 ? 1 : (h < 15 ? 2 : 3));
      var pop = d === 0 ? (h < 18 ? 0 : 10) : (h < 9 ? 10 : (h < 15 ? 20 : 30));
      hourly.push({
        time: (d === 0 ? '2026-12-14' : '2026-12-15') + 'T' + (h < 10 ? '0' : '') + h + ':00:00+09:00',
        code: code, temp: Math.round(temp), pop: pop
      });
    }
  }

  // ---------- 予定 ----------
  var events = [
    { title: '家族の記念日', start: '2026-12-14', end: '2026-12-15', allDay: true, location: '' },
    { title: '面談', start: at('12-14 15:00'), end: at('12-14 16:00'), allDay: false, location: '' },
    { title: '夕食の買い物', start: at('12-14 18:30'), end: at('12-14 19:30'), allDay: false, location: '' }
  ];

  // ---------- ゴミ出し ----------
  var BURN6 = ['燃やせるごみ', 'ビン', 'カン', 'ペットボトル', '古紙', '古布'];
  var trash = {
    now: null, // いまは出せる品目なし
    next: { start: at('12-14 15:00'), end: at('12-15 08:00'), items: BURN6.slice() },
    // 2件目以降はダミーの時間帯(実際のマンションのルールは config シートに置き、ここには書かない)
    upcoming: [
      { start: at('12-14 15:00'), end: at('12-15 08:00'), items: BURN6.slice() },
      { start: at('12-16 18:00'), end: at('12-17 09:00'), items: ['燃えないごみ', '有害'] },
      { start: at('12-18 18:00'), end: at('12-19 09:00'), items: ['燃やせるごみ'], cityOnly: ['プラスチック'] },
      { start: at('12-21 15:00'), end: at('12-22 08:00'), items: ['燃やせるごみ', 'ビン', 'カン', 'ペットボトル'] },
      { start: at('12-23 18:00'), end: at('12-24 09:00'), items: ['古紙', '古布'] },
      { start: at('12-25 18:00'), end: at('12-26 09:00'), items: ['燃やせるごみ'] },
      { start: at('12-28 15:00'), end: at('12-29 08:00'), items: [], noCollection: true }
    ],
    notices: [
      { kind: 'no_collection', date: '2026-12-29', text: '市の収集なし' }
    ]
  };

  // ---------- 運行情報 ----------
  var transit = {
    mailCheckedAt: minsAgo(1),
    lines: [
      { name: '京王線', status: 'abnormal',
        summary: '21:38頃、新宿駅で発生した信号関係故障の影響で、列車に遅れが出ています。',
        since: '2026-12-13T21:38:00+09:00', asOf: '2026-12-13T22:09:00+09:00',
        lastCheckedAt: minsAgo(3), monitoring: true },
      { name: '京王井の頭線', status: 'normal', summary: '', asOf: null, since: null, lastCheckedAt: minsAgo(1), monitoring: false },
      { name: 'JR山手線', status: 'normal', summary: '', asOf: null, since: null, lastCheckedAt: minsAgo(1), monitoring: false },
      { name: '副都心線', status: 'unknown', summary: '', asOf: null, since: null, lastCheckedAt: null, monitoring: false }
    ]
  };

  // ---------- 室温・家電 ----------
  var room = {
    rooms: [
      { name: 'リビング', temperature: 22.5, humidity: 48, measuredAt: minsAgo(1) },
      { name: '寝室', temperature: 20.0, measuredAt: minsAgo(1) }
    ]
  };
  // 家電のIDは仮のもの(実際の機器IDは config シートに置く)
  function ac(id, mode, temp) {
    return { id: id, name: 'エアコン', type: 'AC', state: { power: true, mode: mode, temp: temp },
      buttons: [
        { key: 'power_on', label: '運転' }, { key: 'power_off', label: '停止' },
        { key: 'mode_warm', label: '暖房' }, { key: 'mode_cool', label: '冷房' }, { key: 'mode_dry', label: '除湿' },
        { key: 'temp_down', label: '−' }, { key: 'temp_up', label: '＋' }
      ] };
  }
  function light(id) {
    return { id: id, name: '照明', type: 'LIGHT', buttons: [{ key: 'on', label: 'つける' }, { key: 'off', label: '消す' }] };
  }
  var remo = {
    rooms: [
      { name: 'リビング', appliances: [ac('mock-ac-living', 'warm', 22), light('mock-light-living'),
        { id: 'mock-tv-living', name: 'テレビ', type: 'TV',
          buttons: [{ key: 'power', label: '電源' }, { key: 'vol_down', label: '音量 −' }, { key: 'vol_up', label: '音量 ＋' }] }] },
      { name: '寝室', appliances: [ac('mock-ac-bedroom', 'warm', 20), light('mock-light-bedroom')] }
    ]
  };

  // ---------- 赤ちゃん(産後) ----------
  // 過去24時間: 授乳8回(母乳4・ミルク3・搾母乳1)、おむつ5回、睡眠3回
  var timeline24h = [
    { time: at('12-13 15:40'), kind: 'formula', amountMl: 60 },
    { time: at('12-13 16:05'), kind: 'pee' },
    { time: at('12-13 18:20'), kind: 'breast', minutes: 15 },
    { time: at('12-13 19:30'), kind: 'poop' },
    { time: at('12-13 21:05'), kind: 'formula', amountMl: 70 },
    { time: at('12-13 23:15'), kind: 'breast', minutes: 16 },
    { time: at('12-13 23:40'), kind: 'sleep' },
    { time: at('12-14 02:10'), kind: 'wake' },
    { time: at('12-14 02:30'), kind: 'expressed', amountMl: 40 },
    { time: at('12-14 05:20'), kind: 'breast', minutes: 15 },
    { time: at('12-14 05:25'), kind: 'pee' },
    { time: at('12-14 05:26'), kind: 'poop' },
    { time: at('12-14 05:45'), kind: 'sleep' },
    { time: at('12-14 08:50'), kind: 'wake' },
    { time: at('12-14 09:40'), kind: 'formula', amountMl: 70 },
    { time: at('12-14 10:00'), kind: 'sleep' },   // 対になる「起きる」がない(要確認の見本)
    { time: at('12-14 11:30'), kind: 'pee' },
    { time: at('12-14 13:30'), kind: 'breast', minutes: 14 }
  ];

  // 日別(12/1〜12/14の14日分。12/14は途中まで)
  var D0 = Date.parse('2026-12-01T00:00:00+09:00');
  var col = {
    formulaMl:      [320, 300, 340, 310, 280, 300, 260, 280, 250, 270, 240, 260, 230, 140],
    expressedMl:    [0, 40, 0, 60, 40, 80, 40, 60, 80, 40, 60, 80, 40, 40],
    breastLeftMin:  [40, 45, 50, 55, 60, 58, 62, 65, 70, 66, 72, 70, 74, 32],
    breastRightMin: [38, 42, 48, 50, 55, 57, 60, 60, 66, 64, 68, 70, 70, 30],
    feedBreast:     [5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 7, 8, 4],
    feedFormula:    [6, 6, 6, 5, 5, 5, 4, 4, 4, 4, 4, 4, 3, 2],
    feedExpressed:  [0, 1, 0, 1, 1, 2, 1, 1, 2, 1, 1, 2, 1, 1],
    pee:            [7, 8, 8, 9, 8, 9, 9, 10, 9, 9, 10, 9, 10, 5],
    poop:           [5, 4, 5, 6, 5, 6, 5, 5, 6, 5, 6, 5, 6, 3],
    longestGapMin:  [200, 210, 195, 220, 230, 215, 240, 235, 250, 245, 210, 205, 200, 175]
  };
  var babyDaily = [];
  for (var i = 0; i < 14; i++) {
    var row = { date: new Date(D0 + i * 86400000 + 9 * 3600000).toISOString().slice(0, 10), partial: i === 13 };
    for (var key in col) { if (col.hasOwnProperty(key)) row[key] = col[key][i]; }
    babyDaily.push(row);
  }

  // 体重: 出生時 2,532g(11/27)→ 最新 2,778g(12/14)。測定6回
  var weights = [
    { date: '2026-11-29', kg: 2.448, diffG: -84, perDayG: -42.0 },
    { date: '2026-11-30', kg: 2.415, diffG: -33, perDayG: -33.0 },
    { date: '2026-12-03', kg: 2.492, diffG: 77,  perDayG: 25.7 },
    { date: '2026-12-07', kg: 2.590, diffG: 98,  perDayG: 24.5 },
    { date: '2026-12-10', kg: 2.680, diffG: 90,  perDayG: 30.0 },
    { date: '2026-12-14', kg: 2.778, diffG: 98,  perDayG: 24.5 }
  ];

  var baby = {
    lastFeedingAt: at('12-14 13:30'),   // 1.0時間前
    lastDiaperAt: at('12-14 11:30'),    // 3.0時間前
    last24h: { feedings: 13, diapers: 15, pee: 9, poop: 6, formulaMl: 200 },
    thresholds: { feedingWarnMin: 180, feedingAlertMin: 240, diaperWarnMin: 240, diaperAlertMin: 300 },
    timeline24h: timeline24h,
    daily: babyDaily,
    birth: { date: '2026-11-27', weightG: 2532 },
    weight: {
      latestKg: 2.778, measuredOn: '2026-12-14', gainFromBirthG: 246,
      perDayG: { fromBirth: 14.5, fromMin: 25.9, fromPrev: 24.5 },
      min: { date: '2026-11-30', kg: 2.415 }, prev: { date: '2026-12-10', kg: 2.680 }
    },
    weights: weights,
    coverageDays: 14,
    nextFeedingHint: { at: at('12-14 16:20'), medianGapMin: 170, basis: '直近7日の授乳間隔の中央値' },
    feedExpiresInDays: 62
  };

  // ---------- 妊娠期 ----------
  var pregnancy = {
    dueDate: '2027-03-13', daysToDue: 89, remainingWeeks: 12, remainingDays: 5,
    gestationWeeks: 27, gestationDays: 2, gestationMonth: 7, overdue: false,
    content: {
      week: 27,
      growth: '(仮)この文章は仮のものです。赤ちゃんは体つきが少しずつふっくらしてくる時期とされています。お腹の中で手足をよく動かし、胎動を感じやすくなる人も多いようです。',
      advice: '(仮)この文章は仮のものです。お腹が大きくなり、腰や背中に負担がかかりやすくなります。こまめに休み、無理のない姿勢で過ごしましょう。',
      prev: { week: 26,
        growth: '(仮)この文章は仮のものです。前の週の赤ちゃんの成長の文が入ります。',
        advice: '(仮)この文章は仮のものです。前の週のアドバイスの文が入ります。' },
      next: { week: 28,
        growth: '(仮)この文章は仮のものです。次の週の赤ちゃんの成長の文が入ります。',
        advice: '(仮)この文章は仮のものです。次の週のアドバイスの文が入ります。' },
      sourceNote: '(仮)出典のメモは pregnancy_weekly シートの内容を表示します。'
    }
  };

  var aiNote = {
    text: 'ここ3日は、夜の授乳の間隔がやや短めです(記録の傾向であり、診断ではありません)。',
    updatedAt: at('12-14 06:30')
  };

  // 見本: &demo=stale で「取得失敗が続いた」状態を再現する
  function applyDemo(state, demo) {
    if (demo !== 'stale') return state;
    var s = state.sections;
    s.weather.status = 'stale'; s.weather.updatedAt = minsAgo(185);   // 3時間以上前 → 赤
    s.room.status = 'stale'; s.room.updatedAt = minsAgo(7);
    s.calendar.status = 'stale'; s.calendar.updatedAt = minsAgo(14);
    if (s.baby) { s.baby.status = 'stale'; s.baby.updatedAt = minsAgo(9); }
    s.transit.data.mailCheckedAt = minsAgo(16);                        // メール確認が止まった
    s.transit.data.lines.forEach(function (l) { l.status = 'unknown'; });
    return state;
  }

  window.MOCK_NOW = NOW;
  window.buildMockState = function (mode, demo) {
    var sections = {
      weather: ok({ daily: daily, hourly: hourly }, 20),
      calendar: ok({ events: events }, 2),
      trash: ok(trash, 10),
      transit: ok(transit, 1),
      room: ok(room, 1),
      remo: ok(remo, 30),
      aiNote: ok(aiNote, 480)
    };
    if (mode === 'pregnancy') {
      sections.pregnancy = ok(pregnancy, 30);
    } else {
      sections.baby = ok(baby, 1);
    }
    // 呼ぶたびに新しい複製を返す(画面側で書き換えても元に影響させない)
    var st = JSON.parse(JSON.stringify({
      generatedAt: NOW_ISO, babyMode: mode === 'pregnancy' ? 'pregnancy' : 'postpartum', sections: sections
    }));
    return applyDemo(st, demo);
  };
})();
