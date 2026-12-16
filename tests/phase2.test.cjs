'use strict';
const {test}=require('node:test'), {strict:assert}=require('node:assert');
const {readFileSync}=require('node:fs'), {join}=require('node:path');
const {createContext,runInContext}=require('node:vm'), {createHash}=require('node:crypto');
const base=Date.parse('2026-01-01T14:50:00Z'), hour=3600000, day=24*hour;
const code=['Code.gs','Providers.gs','RemoControls.gs','SwitchBot.gs'].map(f=>readFileSync(join(__dirname,'../apps-script',f),'utf8')).join('\n');
const fixtureKey=()=> 'x'.repeat(39)+'y';
const jst=(ms)=>new Date(ms+9*hour).toISOString();
function setup(){
  const props=new Map([['API_SHARED_TOKEN',fixtureKey()],['WEATHER_LATITUDE','0'],['WEATHER_LONGITUDE','0'],['CALENDAR_ID','fixture']]);
  const prop={getProperty:k=>props.has(k)?props.get(k):null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)};
  const cache=new Map();
  const flags={now:base,weather:0,calendar:0,wFail:false,cFail:false,lock:true,ticks:0};
  const ev=(title,from,to,all)=>({getStartTime:()=>new Date(from),getEndTime:()=>new Date(to),getTitle:()=>title,isAllDayEvent:()=>all,getLocation:()=>''});
  const dates=Array.from({length:7},(_,i)=>jst(base+i*day).slice(0,10));
  const hours=dates.flatMap(d=>Array.from({length:24},(_,h)=>d+'T'+String(h).padStart(2,'0')+':00'));
  const range=(array,value)=>array.map(()=>value);
  const weather={timezone:'Asia/Tokyo',daily:{time:dates,weather_code:range(dates,1),temperature_2m_max:range(dates,8),temperature_2m_min:range(dates,-2),precipitation_probability_max:range(dates,null)},hourly:{time:hours,weather_code:range(hours,1),temperature_2m:range(hours,4),precipitation_probability:range(hours,20)}};
  const fixture=[
    ev('終了境界','2025-12-31T13:00:00Z','2025-12-31T15:00:00Z',false),
    ev('年またぎ','2025-12-31T14:00:00Z','2025-12-31T17:00:00Z',false),
    ev('終日','2025-12-31T15:00:00Z','2026-01-01T15:00:00Z',true),
    ev('同じ予定','2026-01-01T03:00:00Z','2026-01-01T03:30:00Z',false),
    ev('同じ予定','2026-01-01T03:00:00Z','2026-01-01T03:30:00Z',false),
    ev('翌日','2026-01-01T15:00:00Z','2026-01-01T16:00:00Z',false)
  ];
  const cal={getTimeZone:()=> 'Asia/Tokyo',getEvents:(a,b)=>{flags.calendar++;if(flags.cFail)throw Error();flags.bounds=[a.toISOString(),b.toISOString()];return fixture.slice();}};
  const ctx=createContext({
    Date:class extends Date{static now(){return flags.now;}},
    PropertiesService:{getScriptProperties:()=>prop},
    CacheService:{getScriptCache:()=>({get:k=>cache.has(k)&&cache.get(k).expires>flags.now?cache.get(k).value:null,put:(k,v,s)=>cache.set(k,{value:v,expires:flags.now+s*1000})})},
    LockService:{getScriptLock:()=>({tryLock:()=>flags.lock,waitLock:()=>{},releaseLock:()=>{}})},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(a,v)=>createHash(a).update(v).digest(),base64EncodeWebSafe:v=>v.toString('base64url'),newBlob:v=>({getBytes:()=>Buffer.from(v)}),formatDate:(v,zone)=>zone==='Pacific/Kiritimati'?new Date(v.getTime()+14*hour).toISOString().slice(0,10):jst(v.getTime()).slice(0,10)},
    CalendarApp:{getCalendarById:k=>k==='fixture'?cal:null},
    UrlFetchApp:{fetchAll:([{url}])=>{flags.weather++;flags.forecastURL=url;return [{getResponseCode:()=>flags.wFail?503:200,getContentText:()=>JSON.stringify(weather)}]}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>text})},
    ScriptApp:{EventType:{CLOCK:'clock'},getProjectTriggers:()=>Array.from({length:flags.ticks},()=>({getHandlerFunction:()=> 'tick',getEventType:()=> 'clock'})),newTrigger:name=>({timeBased:()=>({everyMinutes:n=>{assert.equal(n,1);return {create:()=>flags.ticks++};}})})}
  });
  runInContext(code,ctx);
  const api=(action='state',keys=[fixtureKey()])=>JSON.parse(ctx.doGet({parameters:{action:[action],k:keys}}));
  return {props,prop,cache,flags,api,ctx,weather,cal,ev};
}
test('トークン不一致・欠落・重複や未対応アクションでは取得しない',()=>{
  const t=setup();
  for(const k of [[],['bad'],[fixtureKey(),fixtureKey()],['x'.repeat(40)]]) assert.deepEqual(t.api('state',k),{error:'unauthorized'});
  assert.deepEqual(t.api('unimplemented'),{error:'unsupported_action'});
  assert.deepEqual(JSON.parse(t.ctx.doPost()),{error:'invalid_body'});
  assert.equal(t.flags.weather+t.flags.calendar,0);
});
test('stateの天気・予定、年またぎ・終日・重複・境界を確認',()=>{
  const t=setup(),r=t.api();
  assert.equal(r.generatedAt,new Date(base).toISOString());
  assert.equal(r.sections.weather.status,'ok');
  assert.equal(r.sections.weather.data.daily.length,7);
  assert.equal(r.sections.weather.data.hourly.length,48);
  assert.equal(r.sections.weather.data.daily[0].precipitationProbability,null);
  assert.match(t.flags.forecastURL,/timezone=Asia%2FTokyo/);
  assert.deepEqual(t.flags.bounds,['2025-12-31T15:00:00.000Z','2026-01-01T15:00:00.000Z']);
  assert.deepEqual(r.sections.calendar.data.events.map(e=>e.title),['年またぎ','終日','同じ予定']);
  assert.equal(r.sections.calendar.data.events[1].allDay,true);
});
test('元カレンダーのタイムゾーンがUTC+14でも終日の日付を維持',()=>{
  const t=setup();
  t.cal.getTimeZone=()=> 'Pacific/Kiritimati';
  t.cal.getEvents=()=>[];
  t.cal.getEventsForDay=()=>[t.ev('現地の1月1日','2025-12-31T10:00:00Z','2026-01-01T10:00:00Z',true)];
  const events=t.api().sections.calendar.data.events;
  assert.deepEqual(events,[{title:'現地の1月1日',start:'2025-12-31T15:00:00.000Z',end:'2026-01-01T15:00:00.000Z',allDay:true,location:''}]);
});
test('TTL、コールドエラー、読み込み失敗時の保持・再試行抑制',()=>{
  const t=setup();
  const first=t.api();
  t.cache.clear();
  t.flags.now+=8*60000;
  t.flags.cFail=true;
  let r=t.api();
  assert.equal(r.sections.calendar.status,'stale');
  assert.deepEqual(r.sections.calendar.data,first.sections.calendar.data);
  assert.equal(r.sections.calendar.updatedAt,first.sections.calendar.updatedAt);
  assert.equal(r.sections.weather.status,'ok');
  assert.equal(t.flags.weather,1);
  t.api();assert.equal(t.flags.calendar,2);
  t.flags.now+=2*60000;
  assert.equal(t.api().sections.calendar.status,'error'); // JST翌日には前日の予定を返さない
  t.flags.cFail=false;t.flags.now+=60000;
  assert.equal(t.api().sections.calendar.status,'ok');
  const cold=setup();cold.flags.wFail=true;
  assert.deepEqual(cold.api().sections.weather,{status:'error',updatedAt:null,data:null});
});
test('不正な天気列・ロック競合・設定変更を安全に扱う',()=>{
  const t=setup();t.weather.daily.weather_code.pop();
  assert.equal(t.api().sections.weather.status,'error');
  t.props.set('CALENDAR_ID','unconfigured');
  assert.equal(t.api().sections.calendar.status,'error');
  const cold=setup();cold.flags.lock=false;
  assert.equal(cold.api().sections.weather.status,'error');
  assert.equal(cold.flags.weather,0);
});
test('時計トリガーが重複せず2分枠を1回だけ扱う',()=>{
  const t=setup(),c=t.ctx;
  c.installTickTrigger();c.installTickTrigger();
  assert.equal(t.flags.ticks,1);
  const n=Math.floor(base/120000)*120000;
  assert.equal(c.claimTick_(t.prop,n),true);
  assert.equal(c.claimTick_(t.prop,n+119999),false);
  assert.equal(c.claimTick_(t.prop,n+120000),true);
  t.flags.lock=false;
  assert.doesNotThrow(()=>c.tick());
});

test('JSTの翌日には天気を取り直し、失敗時にだけ前の予報をstaleで返す',()=>{
  const t=setup();
  const before=t.api().sections.weather;
  assert.equal(before.data.daily[0].date,'2026-01-01');
  t.flags.now+=10*60000;
  t.flags.wFail=true;
  const fallback=t.api().sections.weather;
  assert.equal(t.flags.weather,2);
  assert.equal(fallback.status,'stale');
  assert.deepEqual(fallback.data,before.data);
  t.flags.wFail=false;t.flags.now+=60000;
  t.weather.daily.time.shift();t.weather.daily.time.push('2026-01-08');
  const after=t.api().sections.weather;
  assert.equal(t.flags.weather,3);
  assert.equal(after.status,'ok');
  assert.equal(after.data.daily[0].date,'2026-01-02');
  assert.equal(after.data.hourly[0].time,'2026-01-02T00:00:00+09:00');
});
