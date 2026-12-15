'use strict';
(function () {
 const $=s=>document.querySelector(s);
 const stage=$('#stage'), main=$('#main'), header=$('#header'), veil=$('#veil'), body=$('#sheet-body'), tip=$('#tip');
 const q=new URLSearchParams(location.search);
 // ファイルを直接開いた場合は見本を表示。明示的に無効にした時は何も出さない。
 if(q.has('mock') && q.get('mock')!=='1') return;
 const m=sample;
 let light=q.get('theme')==='light', after=q.get('mode')==='postpartum';
 let page=after&&['2','3'].includes(q.get('page'))?Number(q.get('page')):1;
 let span=14, charts=[], active=null, idle, pop, start=null, tapGuard=0;
 let sheetAction=null,offlineAt=0,offlineTimer;
 // 通信状態のみ端末を参照。表示データは常に同じ見本を保ち、再取得しない。
 function connection(){
   const state=$('.status');
   if(!state)return;
   clearInterval(offlineTimer);
   if(navigator.onLine){
     offlineAt=0;
     state.innerHTML='<b><i></i>仮データ</b><small>14:30 更新</small>';
     state.setAttribute('aria-label','オンライン・仮データ・14:30 更新');
     return;
   }
   if(!offlineAt)offlineAt=Date.now();
   function update(){
     const mins=Math.max(0,Math.floor((Date.now()-offlineAt)/60000));
     state.innerHTML='<b class="warn"><i></i>オフライン</b><small>'+mins+'分前の情報</small>';
   }
   update();offlineTimer=setInterval(update,60000);
 }
 window.addEventListener('online',connection);
 window.addEventListener('offline',connection);
 const days='月火水木金土日', weekday=i=>days[i%7];
 const iconPaths={
   calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2-3v6M17 2v6M3 11h18M8 15h2m4 0h2m-8 3h2',
   trash:'M3 6h18M9 6V3h6v3M5 6l1.3 14a1 1 0 0 0 1 1h9.4a1 1 0 0 0 1-1L19 6m-9 4v7m4-7v7',
   rail:'M5 12V5q0-3 7-3t7 3v10q0 3-3 3H8q-3 0-3-3zm0-1h14M5 6h14m-7 0v5m-4 3.5h.5m7 0h.5M8 18l-3 4m11-4 3 4M7 20h10',
   bus:'M4 17V6q0-3 8-3t8 3v11q0 2-2 2H6q-2 0-2-2zM4 7h16M4 13h16M7.5 16h1m7 0h1M6 19v2m12-2v2M2 8v4m20-4v4',
   moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14zM17 2v6m-3-3h6',
   sun:'M17 12A5 5 0 1 1 7 12a5 5 0 1 1 10 0zM12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
   heart:'M12 21C8 18 2 14 2 8.5c0-5 6-8 10-3 4-5 10-2 10 3C22 14 16 18 12 21z',
   baby:'M4 10a8 8 0 0 1 16 0c3 0 3 5 0 5-3 8-13 8-16 0-3 0-3-5 0-5zm5 1h.1m5.8 0h.1m-5 4q2 2 4 0M12 3q-3 5 2 4',
   drop:'M12 2S5 10 5 14a7 7 0 1 0 14 0c0-4-7-12-7-12zM8 14q0 3 3 3',
   room:'M3 11l9-8 9 8v10H3V11zM9 21v-7h6v7',
   bed:'M3 5v15M3 16h18v4m0-4v-5q0-2-2-2h-7v7M3 13h9M7 8a2 2 0 1 0 .1 0',
   star:'M12 2q0 10 10 10-10 0-10 10 0-10-10-10Q12 12 12 2z',
   arrow:'M9 5l7 7-7 7',
   alert:'M11 4q1-2 2 0l9 15q1 2-2 2H4q-3 0-2-2zm1 5v5m0 3.5v.2',
   bottle:'M8 7l8-3 1 3-8 3zm2.5-1L10 4a2 2 0 0 1 4-1l.5 1.5M9 10l-1 3 3 8q1 2 3 1l6-2q2-1 1-3l-3-8-2-2m-7 8 4-1m-3 4 3-1',
   diaper:'M2 5h20v5q0 11-10 11T2 10zM2 9h20M3 12q5 0 6 8m12-8q-5 0-6 8',
   chart:'M3 3v18h18M7 16v-5m5 5V6m5 10V9',
   weight:'M5 3h14q3 0 3 3l-2 13q0 2-2 2H6q-2 0-2-2L2 6q0-3 3-3zM7 8q5-3 10 0l-2 4H9zm5 4 2-4'
 };
 const icon=(key,size=32)=>`<svg class="icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPaths[key]}"/></svg>`;
 const chevron=()=>icon('arrow',24);
 // 三日月に寄り添ううさぎ。透過ベクターのため拡大しても輪郭が崩れない。
 const art=()=>`<svg class="lullaby" aria-hidden="true" viewBox="0 0 300 250">
 <defs><linearGradient id="moon" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#ffdc91"/><stop offset="1" stop-color="#ffb577"/></linearGradient><linearGradient id="fur" x1="0" y1=".1" x2=".3" y2="1"><stop stop-color="#fffdf2"/><stop offset="1" stop-color="#ffeddc"/></linearGradient></defs>
 <circle cx="153" cy="130" r="110" fill="var(--mist)" opacity=".32"/>
 <g fill="var(--artstar)"><path d="M68 32q2 13 13 14-11 1-13 14-2-13-13-14 11-1 13-14M258 107q2 13 13 14-11 1-13 14-2-13-13-14 11-1 13-14M183 8q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10M25 136q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9"/><circle cx="233" cy="55" r="4"/><circle cx="93" cy="16" r="3"/><circle cx="45" cy="98" r="3"/><circle cx="195" cy="53" r="3"/></g>
 <path fill="url(#moon)" d="M145 27C58 26 11 128 73 197s169 32 179-53c-37 55-111 45-140-1-24-41-9-91 33-116Z"/>
 <g transform="rotate(-13 160 143)">
 <ellipse cx="173" cy="165" rx="54" ry="32" fill="#ffe4cf"/><circle cx="224" cy="153" r="14" fill="#fff9ec"/>
 <path fill="url(#fur)" d="M130 118C97 83 98 53 112 52c16 0 26 38 32 51C142 78 151 38 166 44c19 7 2 48-7 64 36 14 31 60-5 67-58 11-67-45-24-57Z"/>
 <path fill="#f3b6ac" d="M128 103Q107 65 114 63t20 38M149 96q9-43 16-42t-10 44"/>
 <g stroke="#643e43" fill="none" stroke-width="3" stroke-linecap="round"><path d="M115 139q5 6 10 0m22-1q5 6 10-1m-25 9 3 2 3-2"/></g>
 <g fill="#f5a9a0" opacity=".75"><ellipse cx="114" cy="148" rx="7" ry="4"/><ellipse cx="161" cy="145" rx="7" ry="4"/></g>
 <ellipse fill="#fff9ed" cx="147" cy="171" rx="17" ry="10"/><ellipse fill="#fff9ed" cx="201" cy="183" rx="15" ry="12"/>
 </g>
 <path fill="var(--cloud)" d="M115 206q3-18 23-16 9-23 32-14 18-24 44-5 14 10 14 23 27-12 36 12H115Z"/><path fill="var(--cloud)" opacity=".68" d="M15 194q6-14 21-11 5-17 23-15 19 3 22 16 15-4 23 10z"/>
 </svg>`;
 function sky(type,small=false){
   const sunny=type.includes('晴れ'), rain=type==='雨', cloudy=type!=='晴れ';
   return `<svg role="img" aria-label="${type}" class="sky ${small?'small':''}" viewBox="0 0 96 76">
   ${sunny?`<g transform="${cloudy?'translate(33 29) scale(.77)':'translate(48 38)'}"><circle r="21.5" fill="var(--sun)"/>${Array.from({length:8},(_,i)=>`<path d="M0-28v-7" transform="rotate(${i*45})" stroke="var(--sun)" stroke-width="5" stroke-linecap="round"/>`).join('')}</g>`:''}
   ${cloudy?`<path transform="translate(${sunny?12:0} ${rain?-6:sunny?4:-1})" d="M25 61C5 61 4 34 23 33 25 4 65 7 66 32 92 26 94 61 73 61Z" fill="${rain?'var(--storm)':'var(--cloudy)'}"/>`:''}
   ${rain?'<path d="M32 62l-4 9m22-9-4 9m22-9-4 9" stroke="var(--rain)" stroke-linecap="round" stroke-width="5"/>':''}</svg>`;
 }
 function heading(key,name,right=''){
   return `<div class="heading"><h2>${icon(key)}${name}</h2><span class="meta">${right}${chevron()}</span></div>`;
 }
 function resized(){
   const s=Math.min(innerWidth/1920,innerHeight/1200);
   stage.style.transform=`translate(-50%,-50%) scale(${s})`;
 }
 function top(){
  header.innerHTML=`<div class="date-time"><strong>14<span>:</span>30</strong><div><small>2026年</small><b>12月14日<span>月</span></b></div></div>
  <div class="nav">${after?[1,2,3].map((n,i)=>`<button data-page="${n}" aria-label="${['今日','赤ちゃんの1日と推移','体重'][i]}" aria-current="${n===page}"><i></i></button>`).join(''):''}</div>
  <div class="rooms">${m.rooms.map((r,i)=>`<button data-room="${i}">${icon(i?'bed':'room',32)}<span>${r[0]}</span><b>${r[1]}<small>℃</small></b>${r[2]?`<em>${icon('drop',21)}${r[2]}%</em>`:''}</button>`).join('')}</div>
  <div class="head-end"><div class="status"><b><i></i>仮データ</b><small>14:30 更新</small></div>
  <button class="mode" data-mode aria-label="${after?'妊娠期':'産後'}に切り替え">${icon(after?'baby':'heart',26)}${after?'産後':'妊娠期'}</button>
  <button data-theme class="theme" aria-label="${light?'ダーク':'ライト'}に切り替え">${icon(light?'moon':'sun',32)}</button></div>`;
 }
 const weekCopy=(w,i)=>`<div class="copy"><h3>${icon(i?'star':'heart',28)}${i?'今週のアドバイス':'今週の赤ちゃんの成長'}${chevron()}</h3><p>${m.weeks[w][i]}</p></div>`;
 function expecting(){
   return `<button data-detail="preg" class="panel hero expecting">
     <div class="hero-top"><div class="hero-title">${icon('heart',33)}出産まで</div>
     <div class="count"><span>あと</span><strong>89</strong><span>日</span></div>
     <div class="due">出産予定日　<b>2027年3月13日</b></div>${art()}</div>
     <div class="term"><div><b>27</b>週<b>2</b>日 <span>妊娠7ヶ月</span></div>
     <div class="track"><i></i></div></div>
     <div class="stories">${weekCopy(1,0)}${weekCopy(1,1)}</div>
   </button>`;
 }
 function baby(){
  return `<section class="panel hero baby"><div class="hero-title">${icon('baby')}赤ちゃん</div>${art()}
   <div class="elapsed">${[['bottle','授乳','13:30',m.config.feedWarn],['diaper','おむつ','11:30',m.config.diaperWarn]].map(([key,name,at,w])=>{
      const mins=m.now-m.minutes(at);
      return `<div class="metric ${mins>=w+60?'danger':mins>=w?'warn':''}"><h3>${icon(key,32)}前回の${name}から</h3><div><strong>${(mins/60).toFixed(1)}</strong>時間</div><small>前回　${at}</small></div>`;
     }).join('')}</div>
   <div class="totals"><h3>過去24時間</h3>
   ${[['bottle','授乳','13','回',''],['diaper','おむつ','15','回','おしっこ 9・うんち 6'],['drop','ミルク','200','ml','']].map(([k,t,n,u,s])=>`<div>${icon(k)}${t}<small>${s}</small><b>${n}</b>${u}</div>`).join('')}</div></section>`;
 }
 const events=()=>m.events.map((e,i)=>`<div class="event"><time>${e[0]}</time><i></i><span>${e[1]}</span>${i===0?icon('heart',25):''}</div>`).join('');
 const notice=()=>`<div class="notice">${icon('alert',25)}12/29　市の収集なし</div>`;
 function schedule(){
  return `<div class="stack">
  <button class="panel plan" data-detail="events">${heading('calendar','今日の予定','3件')}<div class="events">${events()}</div></button>
  <button class="panel trash" data-detail="trash">${heading('trash','ゴミ出し')}<div class="trash-body">
  <div class="nothing">いま出せる品目はありません</div>
  <div class="next-time">次は <b>今日 15:00</b> 〜 <b>明日 8:00</b></div>
  <div class="items">${m.trash.map(t=>`<span>${t}</span>`).join('')}</div>${notice()}</div></button>
  </div>`;
 }
 function transport(){
  return `<div class="stack traffic">
   <section class="panel rail">${heading('rail','鉄道運行情報','12/14 14:28 更新')}
   <div class="line-list">${m.lines.map((l,i)=>`<button data-line="${i}"><div class="line"><i style="background:${l.color}"></i><b>${l.name}</b><span class="state ${l.status}">${l.status==='delay'?icon('alert',25):'<i></i>'}${l.label}</span></div>${l.status==='delay'?`<div class="incident"><b>13:12 発生</b><p>${m.incident}</p><small>最新状況確認: 14:28</small></div>`:''}</button>`).join('')}</div></section>
   <section class="panel bus">${heading('bus','バス時刻表','調布駅北口発')}
   <div class="routes">${m.routes.map((r,i)=>`<button data-bus="${i}"><i style="background:${r.color}"></i>
   <div class="destination"><b>${r.name}</b><span>${r.operator}</span><small>${r.destination} 行</small></div>
   ${r.next.map((n,j)=>`<div class="departure">${m.hhmm(n)}${j?'':`<small>あと${n-m.now}分</small>`}</div>`).join('')}</button>`).join('')}</div></section>
  </div>`;
 }
 function forecast(){
  return `<section class="panel forecast">${m.weather.map(([type,hi,lo,p],i)=>`<button data-weather="${i}" aria-label="12月${14+i}日 ${type}、最高${hi}度、最低${lo}度、降水確率${p}%">
   <div class="weather-date">${i?'12/'+(14+i):'今日'} <span>${weekday(i)}</span></div>
   <div class="weather-info">${sky(type)}<div><b>${hi}°</b><span>${lo}°</span></div></div>
   <div class="rain-chance">${icon('drop',20)}${p}%</div></button>`).join('')}</section>`;
 }
 function home(){return `<div class="home">${after?baby():expecting()}${schedule()}${transport()}</div>${forecast()}`;}

 function timeline(){
   const times=Array.from({length:9},(_,i)=>`<span style="left:${i*12.5}%">${i===8?'いま':m.hhmm((m.now+i*180)%1440)}</span>`).join('');
   const rows=[['睡眠',['sleep','wake']],['授乳',['breast','formula','expressed','pumping']],['おむつ',['pee','poop']]];
   return `<section class="panel timeline"><div class="heading"><h2>${icon('baby')}赤ちゃんの1日</h2><span class="meta">過去24時間　12/13 14:30 〜 12/14 14:30</span></div>
    <div class="axis">${times}</div>
    <div class="lanes">${rows.map(([label,keys])=>{
      const rec=m.timeline.filter(t=>keys.includes(t.kind));
      let bands='',last=-200,end=-1;
      const point=x=>x/1440*100;
      if(keys[0]==='sleep'){
        const bar=(a,b,open)=>`<div class="sleep-band ${open?'open':''}" style="left:${point(a)}%;width:${point(b-a)}%">${open?'要確認':''}</div>`;
        rec.forEach(e=>{
          if(e.kind==='sleep'){if(end>=0)bands+=bar(end,e.offset,true);end=e.offset;}
          else {bands+=bar(Math.max(end,0),e.offset,end<0);end=-1;}
        });
        if(end>=0)bands+=bar(end,1440,true);
      }
      return `<div class="lane"><div>${label} <b>${rec.filter(t=>!['wake','pumping'].includes(t.kind)).length}</b>回</div>
        <div class="track-area">${bands}${rec.map((t,j)=>{
          const near=t.offset-last<64;
          last=t.offset;
          const next=rec[j+1]&&rec[j+1].offset-t.offset<64;
          const sym=m.symbols[t.kind];
          return `<button class="marker ${near?'low':next?'high':''}" style="left:${point(t.offset)}%" data-record="${m.timeline.indexOf(t)}" aria-label="${sym[0]} ${t.time}"><span>${sym[1]}</span><small>${t.time}</small></button>`;
        }).join('')}</div></div>`;
    }).join('')}</div>
    <div class="legend">${[['sleep'],['wake'],['breast'],['formula','expressed'],['pumping'],['pee'],['poop']].map(keys=>`<span>${m.symbols[keys[0]][1]} ${keys.map(k=>m.symbols[k][0]).join('・')}</span>`).join('')}</div>
    </section>`;
 }
 const palette=[['--accent','--sky'],['--violet','--pink'],['--violet','--accent','--sky'],['--sky','--gold'],['--accent']];
 function trends(){
  return timeline()+`<div class="trend-title"><h2>${icon('chart')}日ごとの推移</h2>
    <span id="coverage">${span===28?'データ蓄積中（14日分を表示）':''}</span>
    <div class="tabs">${[7,14,28].map(n=>`<button data-span="${n}" aria-pressed="${n===span}">${n}日</button>`).join('')}</div></div>
    <div class="graphs">${m.daily.map(([title,unit,keys],i)=>`<section class="panel plot">
    <div class="plot-head"><h3>${title}<small>（${unit}）</small></h3><div>${keys.map((key,j)=>`<span><i style="background:var(${palette[i][j]})"></i>${key}</span>`).join('')}</div></div>
    <div class="canvas"><canvas id="chart${i}" role="img" aria-label="${title}の日別グラフ"></canvas></div></section>`).join('')}
    <section class="panel hints"><div><h3>次の授乳の目安</h3><strong>16:00</strong><small>直近7日の間隔の中央値　2時間30分</small></div>
    <div><h3>${icon('star',23)}記録の傾向 <small>AIの所見</small></h3><p>ここ3日は、夜の授乳の間隔がやや短めです<small>(記録の傾向であり、診断ではありません)。</small></p></div></section></div>`;
 }
 function weight(){
   const nf=n=>n.toLocaleString('ja-JP'), plus=n=>(n>0?'+':'')+n;
   const grams=m.weights.map(w=>w[1]), latest=grams.length-1, min=grams.indexOf(Math.min.apply(null,grams));
   const gain=(i,j)=>grams[i]-grams[j];
   const rate=(i,j)=>plus((gain(i,j)/(m.weights[i][2]-m.weights[j][2])).toFixed(1));
   const tiles=[['最新の体重',nf(grams[latest]),'g'],['出生時から',plus(gain(latest,0)),'g'],['出生時からの平均',rate(latest,0),'g/日'],['最低体重から',rate(latest,min),'g/日'],['前回の測定から',rate(latest,latest-1),'g/日']];
   return `<div class="weights"><div class="tiles">${tiles.map(([label,n,u])=>`<section class="panel tile"><h3>${label}</h3><div><strong>${n}</strong> ${u}</div></section>`).join('')}</div>
   <section class="panel weight-chart"><div class="heading"><h2>${icon('chart')}体重の推移 <small>（g）</small></h2><small>11月27日 〜 12月14日</small></div>
   <div class="canvas"><canvas id="weightChart" role="img" aria-label="体重の推移、6回の測定"></canvas></div></section>
   <section class="panel history"><div class="heading"><h2>${icon('weight')}測定記録</h2><small>全6回</small></div>
   <table><thead><tr><th>測定日</th><th>体重</th><th>前回比</th><th>1日あたり</th></tr></thead><tbody>
   ${m.weights.map(([d,g],i)=>`<tr><td>${d} ${!i?'<small>出生時</small>':i===min?'<small>最低体重</small>':''}</td><td>${nf(g)} g</td>
   ${i?`<td class="${gain(i,i-1)>0?'green':'danger'}">${plus(gain(i,i-1))} g</td><td class="${gain(i,i-1)>0?'green':'danger'}">${rate(i,i-1)} g/日</td>`:'<td>―</td><td>―</td>'}</tr>`).reverse().join('')}</tbody></table></section></div>`;
 }
 function draw(){
   if(page===1)return;
   const styles=getComputedStyle(stage), css=key=>styles.getPropertyValue(key).trim();
   const font={family:styles.fontFamily,size:page===2?15:21,weight:500};
   const defaults=()=>({responsive:true,maintainAspectRatio:false,animation:false,devicePixelRatio:1.5,
    plugins:{legend:{display:false},tooltip:{titleFont:font,bodyFont:font,padding:14,displayColors:true}},
    interaction:{mode:'index',intersect:false},scales:{
     x:{stacked:true,border:{display:false},grid:{display:false},ticks:{color:css('--muted'),font,maxRotation:0,autoSkip:true,maxTicksLimit:7}},
     y:{stacked:true,beginAtZero:true,border:{display:false},grid:{color:css('--rule')},ticks:{font,color:css('--muted'),maxTicksLimit:5,precision:0}}}});
   if(page===2){
     m.daily.forEach(([title,u,keys,values],i)=>{
       const options=defaults(), count=Math.min(span,14);
       const labels=Array.from({length:count},(_,j)=>'12/'+(15-count+j));
       options.plugins.tooltip.callbacks={label:c=>c.dataset.label+' '+c.parsed.y+' '+u};
       charts.push(new Chart($('#chart'+i),{type:'bar',options,data:{labels,datasets:keys.map((k,j)=>({
         label:k,data:values[j].slice(-count),backgroundColor:css(palette[i][j]),borderRadius:4,maxBarThickness:36,barPercentage:.89,categoryPercentage:.85
       }))}}));
     });
   } else {
     const options=defaults(), ctx=$('#weightChart').getContext('2d'), fill=ctx.createLinearGradient(0,0,0,335);
     fill.addColorStop(0,css('--wash')); fill.addColorStop(1,'transparent');
     options.scales.y.beginAtZero=false;options.scales.y.suggestedMin=2350;options.scales.y.suggestedMax=2800;
     options.scales.x={type:'linear',min:0,max:17,grid:{display:false},border:{display:false},
       afterBuildTicks:a=>{a.ticks=m.weights.map(w=>({value:w[2]}));},
       ticks:{font,color:css('--muted'),callback:n=>m.weights.find(w=>w[2]===n)[0]}};
     options.plugins.tooltip.callbacks={title:items=>m.weights[items[0].dataIndex][0],label:c=>c.parsed.y.toLocaleString('ja-JP')+' g'};
     charts.push(new Chart(ctx,{type:'line',options,data:{datasets:[{data:m.weights.map(w=>({x:w[2],y:w[1]})),
       fill:'start',borderColor:css('--accent'),backgroundColor:fill,pointBackgroundColor:css('--panel'),pointBorderWidth:5,pointRadius:7,clip:12,pointHoverRadius:9,borderWidth:5,tension:.25}]}}));
   }
 }
 function render(){
   charts.forEach(c=>c.destroy());charts=[];
   document.documentElement.dataset.theme=light?'light':'dark';
   stage.hidden=false;top();connection();main.innerHTML=page===1?home():page===2?trends():weight();draw();
 }
 function goto(n){
   if(!after||n<1||n>3||n===page)return;
   close();page=n;render();
 }
 function close(){
   clearTimeout(pop);tip.hidden=true;
   if(veil.hidden)return;
   veil.hidden=true;body.innerHTML='';sheetAction=null;
   if(active&&active.isConnected)active.focus({preventScroll:true});
   active=null;
 }
 function open(title,content){
   if(veil.hidden)active=document.activeElement;
   $('#title').textContent=title;body.innerHTML=content;veil.hidden=false;body.scrollTop=0;
   $('[data-close]').focus({preventScroll:true});
 }
 const tabs=(values,index,attr)=>`<div class="tabs">${values.map((v,i)=>`<button data-${attr}="${i}" aria-pressed="${i===index}">${v}</button>`).join('')}</div>`;
 function details(id){
   if(id==='events')open('今日の予定　12月14日（月）',`<div class="events">${events()}</div>`);
   if(id==='trash')open('ゴミ出し　今後14日間',notice()+m.upcoming.map((t,i)=>`<div class="trash-row"><b>12/${14+i}（${weekday(i)}）</b>${t}</div>`).join(''));
   if(id==='preg')open('赤ちゃんの成長とアドバイス',m.weeks.map((pair,i)=>`<section class="week ${i===1?'this-week':''}"><h3>${['前の週','今週','次の週'][i]}　${i+26}週</h3><div>${pair.map((t,j)=>`<div><h4>${j?'アドバイス':'赤ちゃんの成長'}</h4><p>${t}</p></div>`).join('')}</div></section>`).join(''));
 }
 function railway(i){
   const l=m.lines[i];
   open('鉄道運行情報　'+l.name,`<div class="rail-detail"><h3 class="${l.status}">${l.label}</h3><p>${l.status==='delay'?'13:12頃、'+m.incident:l.status==='normal'?'現在、事故・遅延に関する情報はありません。':'現在の運行状況を確認できません。'}</p><small>最新状況確認: 14:28</small></div>`);
 }
 function bus(i,d=0){
   const r=m.routes[i], times=r.tables[d], hours=[];
   for(let h=5;h<=24;h++){
     const row=times.filter(n=>Math.floor(n/60)===h);
     if(row.length)hours.push(`<div class="hour-row ${h===14?'current':''}"><b>${h}時</b>${row.map(n=>`<span class="${n>=m.now?'future':''}">${m.hhmm(n).slice(-2)}</span>`).join('')}</div>`);
   }
   open(`${r.name}　${r.operator}バス　調布駅北口 ${r.stop}番のりば`,`<div class="bus-top"><div><h3>${r.destination} 行（ダミー）</h3><p>${r.via} 経由　｜　備考：全便共通・仮ダイヤ</p></div>${tabs(['平日','土曜','日祝'],d,'day')}</div>
   <div class="hours">${hours.join('')}</div><small class="source">出典：表示比較用の仮時刻表（実際の運行時刻ではありません）</small>`);
   sheetAction=n=>bus(i,n);$('.hours').scrollTop=$('.hour-row.current').offsetTop;
 }
 function weather(d){
   const day=d<2?d:0;
   open('時間別天気',`<div class="weather-top">${tabs(['今日 12/14','明日 12/15'],day,'day')}<span>${d>1?'時間別の予報は今日と明日のみです':'気温・降水確率'}</span></div>
   <div class="hourly">${m.hourly[day].map(([h,t,k,p])=>`<div class="${day===0&&h===14?'selected':''}"><b>${h}時</b>${sky(k,true)}<strong>${t}℃</strong><small>${p}%</small></div>`).join('')}</div>`);
   sheetAction=weather;
 }
 const appliances=m.rooms.map(()=>({light:false,ac:false,mode:1,temp:22,tv:false,vol:15}));
 function room(i){
   const r=appliances[i], modes=['冷房','暖房','除湿','自動'];
   const power=(key,label)=>`<button data-device="${key}" aria-pressed="${r[key]}">${label}　${r[key]?'オン':'オフ'}</button>`;
   const control=(key,value,label)=>`<div class="control"><button data-device="${key}-" aria-label="${label}を下げる">−</button><b>${value}</b><button data-device="${key}+" aria-label="${label}を上げる">＋</button></div>`;
   open(m.rooms[i][0]+'の家電　（仮操作）',`<div class="devices"><div>${power('light','照明')}</div>
   <div>${power('ac','エアコン')}<button data-device="mode">運転　${modes[r.mode]}</button>${control('temp',r.temp+'℃','設定温度')}</div>
   ${i?'':`<div>${power('tv','テレビ')}${control('vol','音量 '+r.vol,'音量')}</div>`}</div><small>操作はこの画面内だけで反映され、実際の家電には送信されません。</small>`);
   sheetAction=key=>{
     if(key==='mode')r.mode=(r.mode+1)%modes.length;
     else if(key.endsWith('+')||key.endsWith('-')){
       const k=key.slice(0,-1),n=r[k]+(key.endsWith('+')?1:-1);
       r[k]=k==='temp'?Math.max(16,Math.min(30,n)):Math.max(0,Math.min(100,n));
     }else r[key]=!r[key];
     room(i);
   };
 }
 function record(i,b){
   const t=m.timeline[i],s=m.symbols[t.kind];
   tip.textContent=[s[1],s[0],t.time,t.amount].filter(Boolean).join('　');
   const a=stage.getBoundingClientRect(),r=b.getBoundingClientRect(),scale=a.width/1920;
   tip.hidden=false;
   tip.style.left=Math.max(26,Math.min(1894-tip.offsetWidth,(r.left+r.width/2-a.left)/scale-tip.offsetWidth/2))+'px';
   tip.style.top=((r.top-a.top)/scale-tip.offsetHeight-6)+'px';
   clearTimeout(pop);pop=setTimeout(()=>{tip.hidden=true;},4200);
 }
 function awake(){
   clearTimeout(idle);idle=setTimeout(()=>{close();goto(1);},60000);
 }
 stage.addEventListener('click',e=>{
   awake();
   if(performance.now()<tapGuard)return;
   tip.hidden=true;
   if(e.target===veil)return close();
   const b=e.target.closest('button');
   if(!b)return;
   const d=b.dataset;
   if('close'in d)return close();
   if('theme'in d){light=!light;render();}
   else if('mode'in d){after=!after;page=1;render();}
   else if('page'in d)goto(Number(d.page));
   else if('span'in d){span=Number(d.span);render();}
   else if('detail'in d)details(d.detail);
   else if('line'in d)railway(Number(d.line));
   else if('bus'in d)bus(Number(d.bus));
   else if('day'in d&&sheetAction)sheetAction(Number(d.day));
   else if('room'in d)room(Number(d.room));
   else if('device'in d&&sheetAction)sheetAction(d.device);
   else if('weather'in d)weather(Number(d.weather));
   else if('record'in d)record(Number(d.record),b);
 });
 stage.addEventListener('pointerdown',e=>{
   awake();start=e.isPrimary&&veil.hidden&&after?{x:e.clientX,y:e.clientY,id:e.pointerId}:null;
 });
 window.addEventListener('pointerup',e=>{
   if(!start||start.id!==e.pointerId)return;
   const dx=e.clientX-start.x,dy=e.clientY-start.y;start=null;
   if(Math.abs(dx)>Math.max(35,innerWidth*.045)&&Math.abs(dx)>Math.abs(dy)*1.4){
     tapGuard=performance.now()+360;goto(page+(dx<0?1:-1));
   }
 });
 window.addEventListener('pointercancel',()=>{start=null;});
 window.addEventListener('keydown',e=>{
   awake();
   if(e.key==='Escape')close();
   if(veil.hidden&&['ArrowRight','ArrowLeft'].includes(e.key))goto(page+(e.key==='ArrowRight'?1:-1));
   if(!veil.hidden&&e.key==='Tab'){
     const list=Array.from(veil.querySelectorAll('button'));
     if(e.shiftKey&&document.activeElement===list[0]){e.preventDefault();list[list.length-1].focus();}
     else if(!e.shiftKey&&document.activeElement===list[list.length-1]){e.preventDefault();list[0].focus();}
   }
 });
 window.addEventListener('resize',resized);
 veil.addEventListener('scroll',awake,true);
 window.addEventListener('wheel',awake,{passive:true});
 resized();render();awake();
})();
