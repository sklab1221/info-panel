'use strict';

const query = new URLSearchParams(location.search);
const postpartum = query.get('mode') === 'postpartum';
const offline = query.get('offline') === '1';
const requestedPage = Number(query.get('page'));
let currentPage = postpartum && [1, 2, 3].includes(requestedPage) ? requestedPage : 1;
let period = 14;
let activeCharts = [];
let idleTimer;
let touchStart;

const dashboard = document.querySelector('#dashboard');
const page = document.querySelector('#page');
const sheet = document.querySelector('#sheet');
const sheetBody = document.querySelector('#sheet-body');
const now = new Date(mock.now);
const timezone = 'Asia/Tokyo';
const clockFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: timezone, month: 'long', day: 'numeric', weekday: 'short' });
const numberFormat = new Intl.NumberFormat('ja-JP');
const dateLabel = dateFormat.format(now);
const clockLabel = clockFormat.format(now);
const dateShort = date => date.slice(5).replace(/^0/, '').replace('-0', '/').replace('-', '/');
const formatWeight = value => numberFormat.format(value);
const signed = (value, digits = 0) => (value > 0 ? '+' : value < 0 ? '−' : '±') + Math.abs(value).toFixed(digits);
const stale = () => offline ? '<span class="stale">12分前の情報</span>' : '';
const detailArrow = '<span class="detail-arrow" aria-hidden="true">›</span>';
const heading = (title, action) => action
  ? `<h2><button class="heading-button" type="button" data-action="${action}">${title}${detailArrow}</button></h2>`
  : `<h2>${title}</h2>`;
const weatherIcon = code => `<span class="weather-icon ${code}" aria-hidden="true"><i></i><b></b><em></em></span>`;
const durationHours = date => (Math.max(0, now - Date.parse(date)) / 3600000).toFixed(1);

const records = {
  breast: ['🤱', '母乳', 'feeding'], formula: ['🍼', 'ミルク', 'feeding'],
  expressed: ['🍼', '搾母乳', 'feeding'], pumping: ['🫙', '搾乳', 'feeding'],
  pee: ['💧', 'おしっこ', 'diaper'], poop: ['💩', 'うんち', 'diaper'],
  sleep: ['😴', '寝る', 'sleep'], wake: ['🌞', '起きる', 'sleep']
};

function renderHeader() {
  document.querySelector('#masthead').innerHTML = `
    <div class="date-block">
      <p class="clock-date">${dateLabel}</p>
      <time class="clock" datetime="${mock.now}">${clockLabel}</time>
    </div>
    <div class="header-rooms">
      ${mock.rooms.map((room, index) => `
        <button class="room" type="button" data-action="room:${index}">
          <span class="room-label">${room.name}${detailArrow}</span>
          <span class="room-readings">
            <strong>${room.temperature.toFixed(1)}<small>℃</small></strong>
            ${room.humidity ? `<span>湿度 ${room.humidity}%</span>` : ''}
          </span>${stale()}
        </button>`).join('')}
    </div>
    <div class="connection">
      <p class="connection-status ${offline ? 'offline' : ''}"><i></i>${offline ? '通信が途切れています' : '仮データ表示中'}</p>
      <p>最終更新 <time>${offline ? '14:18' : clockLabel}</time></p>
    </div>`;
}

function overview() {
  return `
    <div class="overview">
      <section class="panel baby-panel ${postpartum ? '' : 'pregnancy'}">${postpartum ? babySummary() : pregnancySummary()}</section>
      <div class="center-column">
        <section class="panel calendar-panel">
          ${heading('今日の予定', 'calendar')}${stale()}
          <div class="agenda">${agendaRows(mock.events.slice(0, 5))}
            ${mock.events.length > 5 ? `<p>ほか${mock.events.length - 5}件</p>` : ''}
          </div>
        </section>
        <section class="panel trash-panel">
          ${heading('ゴミ出し', 'trash')}${stale()}
          <p class="trash-now"><span class="small-dot"></span>いまは出せる品目なし</p>
          <div class="trash-next">
            <p class="muted">次に出せる時間</p>
            <p class="trash-time">${mock.trash.next[0]} <span>→</span> ${mock.trash.next[1]}</p>
            <div class="chips">${mock.trash.items.map(item => `<span>${item}</span>`).join('')}</div>
          </div>
          <p class="trash-notice"><span aria-hidden="true">△</span> ${mock.trash.notices[0]}</p>
        </section>
      </div>
      <section class="panel transit-panel">
        ${heading('運行情報', 'transit')}${stale()}
        <div class="transit-lines">
          ${mock.transit.map((line, index) => `
            <button class="line ${line.status}" type="button" data-action="transit:${index}">
              <span class="line-head"><strong>${line.name}</strong>${statusBadge(line)}</span>
              ${line.summary ? `<span class="incident">${line.summary}</span><span class="as-of">${line.asOf}${detailArrow}</span>` : ''}
            </button>`).join('')}
        </div>
      </section>
    </div>
    <section class="panel weather-panel">
      <div class="weather-title">${heading('週間天気', 'weather')}<p>調布市</p>${stale()}</div>
      <div class="forecast">
        ${mock.weather.map(([day, weekday, code, label, high, low, rain], index) => `
          <button class="forecast-day ${index === 0 ? 'today' : ''}" type="button" data-action="weather"
            aria-label="12月${day}日 ${label} 最高${high}度 最低${low}度 降水確率${rain}%">
            <span class="weather-date">${index === 0 ? '今日' : `12/${day} <small>${weekday}</small>`}</span>
            ${weatherIcon(code)}
            <span class="weather-temps"><strong>${high}°</strong><span>${low}°</span></span>
            <span class="precip"><i aria-hidden="true"></i>${rain}%</span>
          </button>`).join('')}
      </div>
    </section>`;
}

function agendaRows(events) {
  return events.map(({ time, title }) => `<div class="agenda-row"><span class="${time === '終日' ? 'all-day' : 'agenda-time'}">${time}</span><strong>${title}</strong></div>`).join('');
}

function statusBadge(line) {
  const glyph = { abnormal: '!', normal: '✓', unknown: '–' };
  return `<span class="badge ${line.status}"><i aria-hidden="true">${glyph[line.status]}</i>${line.label}</span>`;
}

function babySummary() {
  const baby = mock.baby;
  const hours = Number(durationHours(baby.lastFeeding));
  const feedingTone = hours >= 4 ? 'danger' : hours >= 3 ? 'caution' : '';
  const diaperTone = Number(durationHours(baby.lastDiaper)) >= 4 ? 'caution' : '';
  return `${heading('赤ちゃん')}${stale()}
    <div class="baby-times">
      <div class="elapsed ${feedingTone}">
        <p>前回の授乳から${feedingTone ? ' <span>△ 時間が空いています</span>' : ''}</p>
        <strong class="hero-number">${durationHours(baby.lastFeeding)}<small>時間</small></strong>
      </div>
      <div class="elapsed ${diaperTone}">
        <p>前回のおむつから${diaperTone ? ' <span>△ 時間が空いています</span>' : ''}</p>
        <strong class="hero-number">${durationHours(baby.lastDiaper)}<small>時間</small></strong>
      </div>
    </div>
    <div class="daily-summary">
      <p class="muted">過去24時間</p>
      <div class="daily-numbers">
        <div><p>授乳</p><strong>${baby.feeds}<small>回</small></strong></div>
        <div><p>おむつ</p><strong>${baby.diapers}<small>回</small></strong><span>${baby.pee} おしっこ・${baby.poop} うんち</span></div>
        <div><p>ミルク</p><strong>${baby.formula}<small>ml</small></strong></div>
      </div>
    </div>`;
}

function pregnancySummary() {
  const pregnancy = mock.pregnancy;
  const content = pregnancy.content[27];
  return `${heading('妊娠期')}${stale()}
    <div class="countdown">
      <p>出産予定日 <strong>${pregnancy.dueDate}</strong></p>
      <div class="remaining"><strong class="hero-number"><span>あと</span>${pregnancy.days}<small>日</small></strong><span>あと${pregnancy.remaining}</span></div>
    </div>
    <div class="gestation"><strong>${pregnancy.week}</strong><span>妊娠${pregnancy.month}ヶ月</span></div>
    <div class="pregnancy-notes">
      ${['growth', 'advice'].map(key => `<button type="button" class="pregnancy-note" data-action="pregnancy:${key}">
        <span class="pregnancy-note-heading">${key === 'growth' ? '今週の赤ちゃんの成長' : '今週のアドバイス'} ${detailArrow}</span>
        <span>(仮)この文章は仮のものです。${content[key]}</span>
      </button>`).join('')}
    </div>
    <p class="medical-note">一般的な情報で、医療上の助言ではありません。気になる症状は医師や助産師に相談してください。</p>`;
}

function timelineEvents() {
  return mock.baby.timeline.map(([day, time, kind, amount]) => {
    const date = Date.parse(`2026-12-${day}T${time}:00+09:00`);
    return { time, kind, amount, position: ((date - now) / 86400000 + 1) * 100 };
  });
}

function sleepIntervals(events) {
  const sleeps = events.filter(event => records[event.kind][2] === 'sleep');
  const intervals = [];
  let start = null;
  sleeps.forEach(event => {
    if (event.kind === 'sleep') {
      if (start) intervals.push({ from: start.position, to: event.position, incomplete: 'end' });
      start = event;
    } else {
      intervals.push({ from: start ? start.position : 0, to: event.position, incomplete: start ? '' : 'begin' });
      start = null;
    }
  });
  if (start) intervals.push({ from: start.position, to: 100, incomplete: 'end' });
  return intervals;
}

function timeline() {
  const events = timelineEvents();
  const sleeps = sleepIntervals(events);
  const groups = [
    ['sleep', '睡眠', sleeps.length], ['feeding', '授乳', events.filter(event => records[event.kind][2] === 'feeding').length],
    ['diaper', 'おむつ', events.filter(event => records[event.kind][2] === 'diaper').length]
  ];
  const ticks = Array.from({ length: 9 }, (_, index) => `<span class="tick ${index === 8 ? 'now-tick' : ''}"
    style="--x:${index * 12.5}%">${index === 8 ? 'いま' : clockFormat.format(now.getTime() - (24 - index * 3) * 3600000)}</span>`).join('');
  return `<div class="timeline-scroll"><div class="timeline">
    <div class="timeline-axis">${ticks}</div>
    ${groups.map(([group, label, count]) => {
      let lanes = [-100, -100];
      const marks = events.map((event, index) => {
        const [emoji, name, eventGroup] = records[event.kind];
        if (group !== eventGroup) return '';
        const lane = event.position - lanes[0] < 5 ? 1 : 0;
        lanes[lane] = event.position;
        return `<button type="button" class="timeline-event ${event.kind} lane-${lane}" style="--x:${event.position}%"
          aria-label="${event.time} ${name}${event.amount ? ' ' + event.amount : ''}" aria-expanded="false" data-action="event:${index}">
          <span aria-hidden="true">${emoji}</span><time>${event.time}</time></button>`;
      }).join('');
      return `<div class="timeline-row">
        <div class="timeline-label"><strong>${label}</strong><span>${count}回</span></div>
        <div class="timeline-track">
          ${group === 'sleep' ? sleeps.map(({ from, to, incomplete }) => `<span class="sleep-band ${incomplete}" style="--from:${from}%;--span:${to - from}%">${incomplete ? '<small>要確認</small>' : ''}</span>`).join('') : ''}
          ${marks}
        </div>
      </div>`;
    }).join('')}
    <div class="timeline-bubble" role="status" hidden></div>
    </div></div>
    <div class="timeline-legend">${Object.values(records).map(([icon, name]) => `<span>${icon} ${name}</span>`).join('')}<span class="band-key"><i></i> 睡眠時間</span></div>`;
}

const graphSpecs = [
  { title: 'ミルク量', unit: 'ml', series: [['ミルク', 1, 'mint'], ['搾母乳', 2, 'blue']] },
  { title: '母乳時間', unit: '分', series: [['左', 3, 'mint'], ['右', 4, 'purple']] },
  { title: '授乳回数', unit: '回', series: [['母乳', 5, 'mint'], ['ミルク', 6, 'blue'], ['搾母乳', 7, 'purple']] },
  { title: 'おむつ回数', unit: '回', series: [['おしっこ', 8, 'blue'], ['うんち', 9, 'sand']] },
  { title: '授乳の最長間隔', unit: '時間', series: [['最長間隔', 10, 'purple']] }
];

function trend() {
  const minutes = mock.baby.medianMinutes;
  const next = clockFormat.format(Date.parse(mock.baby.lastFeeding) + minutes * 60000);
  return `
    <section class="panel timeline-panel">
      <div class="section-heading">${heading('過去24時間のタイムライン')}${stale()}<p>12/13 14:30 → 12/14 14:30</p></div>
      ${timeline()}
    </section>
    <section class="panel graphs-panel">
      <div class="section-heading">${heading('日別の推移')}
        <div class="period-control" role="group" aria-label="グラフの期間">
          ${[7, 14, 28].map(days => `<button type="button" data-action="period:${days}" aria-pressed="${days === period}">${days}日</button>`).join('')}
        </div>
      </div>
      <p class="coverage" ${period > mock.baby.daily.length ? '' : 'hidden'}>データ蓄積中 · 直近14日分を表示</p>
      <div class="graphs">
        ${graphSpecs.map(({ title, unit, series }, index) => `<article class="graph-card">
          <h3>${title} <span>${unit}</span></h3>
          <div class="graph-canvas"><canvas id="daily-${index}" role="img" aria-label="${title}の${period}日間のグラフ"></canvas></div>
          <div class="graph-key">${series.map(([name, , tone]) => `<span><i class="swatch ${tone}"></i>${name}</span>`).join('')}</div>
        </article>`).join('')}
      </div>
    </section>
    <div class="trend-bottom">
      <section class="panel next-feed"><div>${heading('次の授乳の目安')}<p>直近7日間の授乳間隔の中央値<br>${Math.floor(minutes / 60)}時間${minutes % 60}分</p></div><strong>${next}</strong></section>
      <section class="panel ai-note">${heading('AIの所見')}<p>${mock.baby.note}</p></section>
    </div>`;
}

function weightStats() {
  const weights = mock.baby.weights;
  const latest = weights[weights.length - 1];
  const birth = weights[0];
  const minimum = weights.reduce((lowest, entry) => entry[1] < lowest[1] ? entry : lowest);
  const previous = weights[weights.length - 2];
  return { weights, latest, birth, minimum, previous };
}

function dailyGain(before, after) {
  return (after[1] - before[1]) / ((Date.parse(after[0]) - Date.parse(before[0])) / 86400000);
}

function weightPage() {
  const { weights, latest, birth, minimum, previous } = weightStats();
  return `<section class="panel weight-summary">
    ${heading('体重')}${stale()}
    <div class="weight-tiles">
      <div class="weight-current"><p>最新の体重</p><strong>${formatWeight(latest[1])}<small>g</small></strong><span>${dateShort(latest[0])} 測定</span></div>
      <div class="tile"><p>出生時からの増加</p><strong>${signed(latest[1] - birth[1])}<small>g</small></strong></div>
      ${[['出生時から', birth], ['最低体重から', minimum], ['前回の測定から', previous]].map(([label, base]) => `
        <div class="tile"><p>${label}</p><strong>${dailyGain(base, latest).toFixed(1)}<small>g / 日</small></strong></div>`).join('')}
    </div>
  </section>
  <section class="panel weight-graph">
    <div class="section-heading">${heading('体重の推移')}<p>${weights.length}回の測定</p></div>
    <div class="weight-canvas"><canvas id="weight-chart" role="img" aria-label="体重の推移（6回の測定）"></canvas></div>
  </section>
  <section class="panel measurements">
    ${heading('測定履歴')}
    <table class="weight-table">
      <thead><tr><th scope="col">日付</th><th scope="col">体重</th><th scope="col">前回比</th><th scope="col">1日あたり</th></tr></thead>
      <tbody>${weights.map((weight, index) => {
        const prior = weights[index - 1];
        const change = prior ? weight[1] - prior[1] : 0;
        const tone = change > 0 ? 'positive' : change < 0 ? 'negative' : '';
        return `<tr><th scope="row">${dateShort(weight[0])}</th><td>${formatWeight(weight[1])} g</td>
          <td class="${tone}">${prior ? signed(change) + ' g' : '—'}</td>
          <td class="${tone}">${prior ? signed(dailyGain(prior, weight), 1) + ' g / 日' : '—'}</td></tr>`;
      }).reverse().join('')}</tbody>
    </table>
  </section>`;
}

function color(name) {
  return getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim();
}

function chartOptions(stacked) {
  const tick = { color: color('muted'), font: { size: Math.max(11, Math.round(innerWidth / 130)) } };
  const axis = { ticks: tick, border: { display: false } };
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: false } },
    scales: {
      x: { ...axis, stacked, grid: { display: false }, ticks: { ...tick, maxTicksLimit: 5, maxRotation: 0 } },
      y: { ...axis, stacked, beginAtZero: stacked, grid: { color: color('line'), drawTicks: false }, ticks: { ...tick, maxTicksLimit: 5, padding: 8 } }
    }
  };
}

function makeDailyCharts() {
  const daily = mock.baby.daily.slice(-period);
  const dates = Array.from({ length: period }, (_, index) => new Date(now.getTime() - (period - index - 1) * 86400000));
  const shortDate = new Intl.DateTimeFormat('ja-JP', { timeZone: timezone, month: 'numeric', day: 'numeric' });
  const labels = dates.map(date => shortDate.format(date));
  const missing = Math.max(0, period - daily.length);
  graphSpecs.forEach(({ series }, index) => {
    const datasets = series.map(([label, field, tone]) => ({
      label, data: dates.map((_, day) => {
        const row = daily[day - missing];
        return row ? (field === 10 ? Number((row[field] / 60).toFixed(2)) : row[field]) : null;
      }),
      backgroundColor: color(tone), borderRadius: 3, maxBarThickness: 25
    }));
    activeCharts.push(new Chart(document.querySelector('#daily-' + index), {
      type: 'bar', data: { labels, datasets }, options: chartOptions(true)
    }));
  });
}

function makeWeightChart() {
  const { weights } = weightStats();
  const options = chartOptions(false);
  const first = Date.parse(weights[0][0]);
  const dayIndex = date => (Date.parse(date) - first) / 86400000;
  const dateForDay = day => dateShort(new Date(first + day * 86400000).toISOString().slice(0, 10));
  const dayPositions = weights.map(([date]) => dayIndex(date));
  options.scales.x = { ...options.scales.x, type: 'linear', min: 0, max: dayPositions[dayPositions.length - 1], offset: true,
    afterBuildTicks: scale => { scale.ticks = dayPositions.map(value => ({ value })); },
    ticks: { ...options.scales.x.ticks, autoSkip: false, callback: dateForDay } };
  options.scales.y.suggestedMin = 2450;
  options.scales.y.suggestedMax = 2850;
  options.plugins.tooltip = { callbacks: { title: points => dateForDay(points[0].parsed.x), label: point => formatWeight(point.parsed.y) + ' g' } };
  activeCharts.push(new Chart(document.querySelector('#weight-chart'), {
    type: 'line',
    data: { datasets: [{ label: '体重', data: weights.map(([date, value]) => ({ x: dayIndex(date), y: value })),
      borderColor: color('mint'), backgroundColor: color('graph-fill'), pointBackgroundColor: color('mint'),
      pointBorderColor: color('surface'), pointBorderWidth: 3, pointRadius: 7, borderWidth: 3, fill: true, tension: 0.22 }] },
    options
  }));
}

function clearCharts() {
  activeCharts.forEach(chart => chart.destroy());
  activeCharts = [];
}

function renderPage() {
  clearCharts();
  page.className = 'page page-' + currentPage;
  page.innerHTML = [overview, trend, weightPage][currentPage - 1]();
  if (currentPage === 2) makeDailyCharts();
  if (currentPage === 3) makeWeightChart();
  renderPager();
}

function renderPager() {
  const titles = ['ホーム', '1日と推移', '体重'];
  document.querySelector('#pager').innerHTML = postpartum
    ? titles.map((title, index) => `<button type="button" data-action="page:${index + 1}" aria-current="${currentPage === index + 1 ? 'page' : 'false'}"><i></i>${title}</button>`).join('')
    : '';
}

function renderAppearance() {
  const light = document.documentElement.dataset.theme === 'light';
  document.querySelector('#appearance').innerHTML = `
    <button type="button" data-action="theme:${light ? 'dark' : 'light'}"><span aria-hidden="true">${light ? '☾' : '☀'}</span> ${light ? 'ダーク' : 'ライト'}</button>`;
}

function setQuery(key, value) {
  const url = new URL(location.href);
  url.searchParams.set(key, value);
  try { history.replaceState(null, '', url.href); } catch (_) { /* 一部のローカル環境では表示だけ切り替える。 */ }
}

function goTo(next) {
  if (!postpartum || ![1, 2, 3].includes(next) || next === currentPage) return;
  const focusedPageButton = document.activeElement.closest('[data-action^="page:"]');
  currentPage = next;
  setQuery('page', next);
  renderPage();
  if (focusedPageButton) document.querySelector(`[data-action="page:${next}"]`).focus();
  window.scrollTo(0, 0);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  setQuery('theme', theme);
  renderAppearance();
  document.querySelector('#appearance button').focus();
  if (currentPage === 1) return;
  clearCharts();
  if (currentPage === 2) makeDailyCharts();
  if (currentPage === 3) makeWeightChart();
}

function setPeriod(days) {
  if (days === period) return;
  period = days;
  document.querySelector('.coverage').hidden = period <= mock.baby.daily.length;
  document.querySelectorAll('[data-action^="period:"]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.action === 'period:' + days));
  });
  graphSpecs.forEach(({ title }, index) => document.querySelector('#daily-' + index).setAttribute('aria-label', title + 'の' + period + '日間のグラフ'));
  clearCharts();
  makeDailyCharts();
}

function hideTimelineBubble() {
  const bubble = page.querySelector('.timeline-bubble');
  if (!bubble) return;
  bubble.hidden = true;
  const button = page.querySelector('.timeline-event[aria-expanded="true"]');
  if (button) button.setAttribute('aria-expanded', 'false');
}

function showTimelineEvent(button, index) {
  const wasOpen = button.getAttribute('aria-expanded') === 'true';
  hideTimelineBubble();
  if (wasOpen) return;
  const event = timelineEvents()[index];
  const bubble = page.querySelector('.timeline-bubble');
  bubble.innerHTML = `<strong>${records[event.kind][1]}</strong><span>${event.time}${event.amount ? ' · ' + event.amount : ''}</span>`;
  const timelineBox = bubble.parentElement.getBoundingClientRect();
  const eventBox = button.getBoundingClientRect();
  bubble.hidden = false;
  bubble.style.left = Math.min(timelineBox.width - bubble.offsetWidth - 8, Math.max(8, eventBox.left - timelineBox.left - 8)) + 'px';
  bubble.style.top = Math.max(0, eventBox.top - timelineBox.top - bubble.offsetHeight - 4) + 'px';
  button.setAttribute('aria-expanded', 'true');
}

function openSheet(title, body) {
  document.querySelector('#sheet-title').textContent = title;
  sheetBody.innerHTML = body;
  sheet.showModal();
  sheetBody.scrollTop = 0;
}

function openTransit(index) {
  const lines = index === undefined ? mock.transit : [mock.transit[index]];
  openSheet('運行情報', lines.map(line => `<article class="detail-item">
    <h3>${line.name} ${statusBadge(line)}</h3>
    ${line.summary ? `<p>${line.summary}</p><p class="muted">${line.asOf}</p>` : ''}
    <p class="muted">最終確認 ${line.checked}</p></article>`).join(''));
}

function openPregnancy(key) {
  const title = key === 'growth' ? '赤ちゃんの成長' : 'アドバイス';
  const weekNames = { 26: '前の週', 27: '今週', 28: '次の週' };
  openSheet(title, [27, 26, 28].map(week => `<article class="detail-item">
    <h3>${weekNames[week]} · ${week}週</h3><p>(仮)この文章は仮のものです。${mock.pregnancy.content[week][key]}</p>
    </article>`).join(''));
}

function openRoom(index) {
  const room = mock.rooms[index];
  const controls = {
    '照明': ['点灯', '消灯'],
    'エアコン': ['電源入', '電源切', '暖房', '冷房', '温度 −', '温度 ＋'],
    'テレビ': ['電源', '音量 −', '音量 ＋']
  };
  openSheet(room.name + 'の家電', `
    <p>${room.temperature.toFixed(1)}℃${room.humidity ? ' · 湿度 ' + room.humidity + '%' : ''}</p>
    ${room.appliances.map(name => `<article class="detail-item"><h3>${name}</h3>
      <div class="appliance-buttons">${controls[name].map(command => `<button type="button" data-action="appliance" data-name="${name}">${command}</button>`).join('')}</div>
    </article>`).join('')}
    <p class="operation-result" role="status"></p>`);
}

function openWeather() {
  const labels = { sun: '晴れ', mixed: '晴れ時々曇り', cloud: '曇り', rain: '雨' };
  const today = mock.hourly[0].date;
  const currentHour = Number(clockLabel.slice(0, 2));
  openSheet('時間別天気', mock.hourly.map(({ date, temperatures, sky, rain }) => {
    const startHour = date === today ? currentHour : 0;
    const hours = temperatures.slice(startHour).map((temp, index) => {
      const hour = index + startHour;
      const part = Math.floor(hour / 6);
      const kind = sky[part];
      return `<div><time>${String(hour).padStart(2, '0')}:00</time>${weatherIcon(kind)}
        <span>${labels[kind]}</span><strong>${temp}℃</strong><span>降水 ${rain[part]}%</span></div>`;
    });
    return `<article class="detail-item"><h3>${date}</h3><div class="hourly">${hours.join('')}</div></article>`;
  }).join(''));
}

function resetIdle() {
  clearTimeout(idleTimer);
  if (currentPage === 1 && !sheet.open) return;
  idleTimer = setTimeout(() => {
    if (sheet.open) sheet.close();
    hideTimelineBubble();
    goTo(1);
  }, 60000);
}

function scheduleMorningReload() {
  // 日本標準時の午前4時は、UTCでは前日の19時。
  const hour = 3600000;
  const day = 24 * hour;
  const cutoff = 19 * hour;
  const current = Date.now();
  const next = (Math.floor((current - cutoff) / day) + 1) * day + cutoff;
  setTimeout(() => location.reload(), next - current);
}

function handleAction(event) {
  if (event.target === sheet) {
    const bounds = sheet.getBoundingClientRect();
    if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) sheet.close();
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) {
    hideTimelineBubble();
    return;
  }
  const [action, value] = button.dataset.action.split(':');
  switch (action) {
    case 'page': goTo(Number(value)); break;
    case 'theme': setTheme(value); break;
    case 'period': setPeriod(Number(value)); break;
    case 'event': showTimelineEvent(button, Number(value)); break;
    case 'calendar': openSheet('今日の予定', agendaRows(mock.events)); break;
    case 'trash': openSheet('ゴミ出し', `<p class="trash-now"><span class="small-dot"></span>いまは出せる品目なし</p>
      <h3>今後14日間（12/14〜12/27）</h3>
      ${mock.trash.windows.map(([time, items]) => `<article class="detail-item"><h3>${time}</h3><p>${items}</p></article>`).join('')}
      <article class="detail-item"><h3>例外日</h3><p class="trash-notice">△ ${mock.trash.notices[0]}</p></article>`); break;
    case 'transit': openTransit(value === undefined ? undefined : Number(value)); break;
    case 'pregnancy': openPregnancy(value); break;
    case 'room': openRoom(Number(value)); break;
    case 'weather': openWeather(); break;
    case 'appliance': sheetBody.querySelector('.operation-result').textContent =
      `仮の操作 · ${button.dataset.name}「${button.textContent}」`; break;
  }
  resetIdle();
}

if (query.get('mock') === '1') {
  if (postpartum && query.has('page') && requestedPage !== currentPage) setQuery('page', currentPage);
  if (!postpartum && query.has('page') && requestedPage !== 1) setQuery('page', 1);
  dashboard.hidden = false;
  renderHeader();
  renderPage();
  renderAppearance();
  resetIdle();
  scheduleMorningReload();

  document.addEventListener('click', handleAction);
  document.addEventListener('pointerdown', resetIdle, { passive: true });
  document.addEventListener('wheel', resetIdle, { passive: true });
  sheet.addEventListener('close', resetIdle);
  document.addEventListener('keydown', event => {
    if (!sheet.open) {
      if (event.key === 'Escape') hideTimelineBubble();
      if (event.key === 'ArrowLeft') goTo(currentPage - 1);
      if (event.key === 'ArrowRight') goTo(currentPage + 1);
    }
    resetIdle();
  });
  page.addEventListener('touchstart', event => {
    const touch = event.changedTouches[0];
    const timelineScroll = event.target.closest('.timeline-scroll');
    const scrollingTimeline = timelineScroll && timelineScroll.scrollWidth > timelineScroll.clientWidth;
    touchStart = postpartum && !sheet.open && event.touches.length === 1 && !scrollingTimeline
      ? { x: touch.clientX, y: touch.clientY } : null;
  }, { passive: true });
  page.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
  page.addEventListener('touchend', event => {
    if (!touchStart) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(deltaX) < 70 || Math.abs(deltaX) < Math.abs(deltaY) * 1.5) return;
    event.preventDefault();
    goTo(currentPage + (deltaX < 0 ? 1 : -1));
    resetIdle();
  }, { passive: false });
}
