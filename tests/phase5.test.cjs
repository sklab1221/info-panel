'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),{join}=require('node:path'),{createContext,runInContext}=require('node:vm'),{createHash}=require('node:crypto');
const code=['Code.gs','Providers.gs','Trash.gs','TrashSheets.gs','TrashImport.gs','BabyData.gs','BabySheets.gs','BabyFeed.gs'].map(f=>readFileSync(join(__dirname,'../apps-script',f),'utf8')).join('\n');
const day=86400000,hour=3600000, NOW=Date.parse('2032-02-02T12:00:00+09:00');
const plain=v=>JSON.parse(JSON.stringify(v));
const utc=n=>new Date(n).toISOString();
const r=(id,ts,type,value,unit,left,right)=>({event_id:id,datetime:utc(ts),type,...(value!==undefined?{value:{value,unit}}:{}),...(left?{leftTime:left}:{}),...(right?{rightTime:right}:{})});
function json(to,days,records=[]){return {schema_version:1,generated_at:utc(to),range:{from:utc(to-days*day),to:utc(to)},records:records.slice().sort((a,b)=>a.datetime.localeCompare(b.datetime))};}
function fixture(){
  const slots=new Map([['API_SHARED_TOKEN','q'.repeat(32)],['SPREADSHEET_ID','fixture-only']]),cache=new Map(), sheets=new Map();
  const gas={now:NOW,calls:0,status:200,payloads:{},throwFetch:false};
  const props={getProperty:k=>slots.get(k)||null,setProperty:(k,v)=>slots.set(k,v),deleteProperty:k=>slots.delete(k),setProperties:o=>Object.entries(o).forEach(([k,v])=>slots.set(k,v))};
  function tab(rows){
    return {getLastRow:()=>rows.length,getMaxRows:()=>100000,getMaxColumns:()=>30,getRange:(a,b,n,m)=>({
      getDisplayValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>rows[a-1+i]&&String(rows[a-1+i][b-1+j]===undefined?'':rows[a-1+i][b-1+j])||'')),
      setNumberFormat:()=>{},setValues:v=>{for(let i=0;i<v.length;i++){if(!rows[a-1+i])rows[a-1+i]=[];for(let j=0;j<v[i].length;j++)rows[a-1+i][b-1+j]=v[i][j];}}
    })};
  }
  const book={getSheetByName:n=>sheets.has(n)?tab(sheets.get(n)):null,insertSheet:n=>{sheets.set(n,[]);return tab(sheets.get(n));}};
  const ctx=createContext({
    Date:class extends Date{static now(){return gas.now;}},
    Utilities:{computeDigest:(_,v)=>createHash('sha256').update(v).digest(),DigestAlgorithm:{SHA_256:'SHA256'},base64EncodeWebSafe:v=>v.toString('base64url'),newBlob:v=>({getBytes:()=>Buffer.from(v)})},
    PropertiesService:{getScriptProperties:()=>props},
    CacheService:{getScriptCache:()=>({get:k=>cache.has(k)&&cache.get(k)[1]>gas.now?cache.get(k)[0]:null,put:(k,v,s)=>cache.set(k,[v,gas.now+s*1000])})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    SpreadsheetApp:{openById:()=>book},
    UrlFetchApp:{fetch:(url,opts)=>{
      gas.calls++;
      assert.equal(opts.followRedirects,false);
      assert.ok(!opts.headers);
      if(gas.throwFetch)throw Error(url);
      const span=url.includes('/28d/')?28:1;
      return {getResponseCode:()=>gas.status,getContentText:()=>JSON.stringify(gas.status===404?{error:{code:'feed_unavailable'}}:gas.payloads[span]||json(gas.now,span))};
    }},
    ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>s})}
  });
  runInContext(code,ctx);
  const config=(more=[])=>sheets.set('config',[['キー','値'],...more]);
  const installFeed=(span)=>slots.set(span===1?'PIYOLOG_FEED_URL_24H':'PIYOLOG_FEED_URL_28D',
    'https://'+'feed.piyolog.com'+'/v1/'+'feed/'+(span===1?'24h':'28d')+'/not-a-real-id/not-a-real-value');
  const api=(token)=>JSON.parse(ctx.doGet({parameters:{action:['state'],k:[token||slots.get('API_SHARED_TOKEN')]}}));
  return {ctx,gas,props,slots,cache,config,sheets,api,installFeed,parse:(j,s=1)=>ctx.babyParse_(j,s,ctx.babyKey_)};
}
test('妊娠JST境界、予定日前日・当日・翌日と確認済み限定、読み取りゼロ',()=>{
  const f=fixture();f.installFeed(1);f.installFeed(28);
  assert.deepEqual(f.api('bad'),{error:'unauthorized'});
  const due='2032-02-03', lmp='2031-04-29';
  f.config([['baby_mode','pregnancy'],['due_date',due],['last_menstrual_period',lmp]]);
  f.sheets.set('pregnancy_weekly',[['週','赤ちゃんの成長','アドバイス','出典のメモ','確認済み'],['40','下書き','','NHS','FALSE'],['39','確認済み例','','NHS','TRUE'],['超過','超過見本','','NHS','TRUE']]);
  let s=f.api();assert.equal(s.babyMode,'pregnancy');assert.equal(s.sections.pregnancy.data.daysToDue,1);
  assert.equal(s.sections.pregnancy.data.content.current.growth,'確認済み例');
  f.gas.now+=day;
  assert.equal(f.api().sections.pregnancy.data.content.current,null);
  assert.equal(f.api().sections.pregnancy.data.daysToDue,0);
  f.gas.now+=day;
  assert.equal(f.api().sections.pregnancy.data.content.current.growth,'超過見本');
  const p=f.ctx.pregnancyView_({config:{due_date:'2032-01-02'}},Date.parse('2031-12-31T14:59:00Z'));
  assert.equal(p.daysToDue,2);
  const pNext=f.ctx.pregnancyView_({config:{due_date:'2032-01-02'}},Date.parse('2031-12-31T15:00:00Z'));
  assert.equal(pNext.daysToDue,1);
  const priority=f.ctx.pregnancyView_({config:{due_date:'2032-01-02',last_menstrual_period:'2031-12-26'}},Date.parse('2031-12-31T15:00:00Z'));
  assert.equal(priority.gestationWeeks,0);assert.equal(priority.gestationDays,6);assert.equal(priority.daysToDue,1);
  f.ctx.tick();
  assert.equal(f.gas.calls,0);
});
test('産後にフィード未設定・不正ホストなら送信せず、実URLも返さない',()=>{
  const f=fixture();f.config([['baby_mode','postpartum']]);
  assert.equal(f.api().sections.baby.data.message,'ぴよログ未設定');
  f.slots.set('PIYOLOG_FEED_URL_24H','https://example.invalid/not-a-feed/secret-placeholder');
  const r=f.api();
  assert.match(r.sections.baby.data.message,/URLを確認/);
  assert.doesNotMatch(JSON.stringify(r),/example\.invalid|secret-placeholder/);
  assert.equal(f.gas.calls,0);
});
test('短期の編集と削除を、あとから来た長期取得で打ち消さない・体重を保持',()=>{
  const f=fixture(), t=NOW-5*hour;
  const long=f.parse(json(NOW,28,[r('milk-old',t,'Formula',50,'ml'),r('changed',t+hour,'Formula',75,'ml'),r('w',t,'Weight',3.01,'kg'),r('far',NOW-4*day,'Poop')]),28);
  const short=f.parse(json(NOW+60000,1,[r('changed',t+2*hour,'Formula',85,'ml')]));
  const init=()=>({rows:[],coverage:[]});
  let a=f.ctx.babyMerge_(f.ctx.babyMerge_(init(),long),short);
  assert.deepEqual(plain(a.rows.map(v=>[v.type,v.value])),[['Poop',null],['Weight',3.01],['Formula',85]]);
  a=plain(a); // 独立実行からカバレッジを読み直しても短期優先。
  const oldAgain=f.ctx.babyMerge_(a,long);
  assert.deepEqual(plain(oldAgain.rows),a.rows);
  const updated=f.ctx.babyMerge_(oldAgain,f.parse(json(NOW+120000,1,[r('w',t,'Weight',3.02,'kg')])));
  assert.equal(updated.rows.find(v=>v.type==='Weight').value,3.02);
});
test('不正区間・未知スキーマは拒否、未知typeとメモを落とし、欠測・数値省略をゼロにしない',()=>{
  const f=fixture();
  const t=NOW-14*hour;
  const rec=[r('x',t,'Formula'),r('y',t+3*hour,'BreastFeeding',80,'ml',300,240),{...r('z',t+4*hour,'Bath'),memo:'never-store-this'},r('w',t+5*hour,'Poop')];
  const src=json(NOW,28,rec);
  assert.throws(()=>f.parse({...src,schema_version:2},28),/schema_unsupported/);
  assert.throws(()=>f.parse(json(NOW,28,[r('no',NOW,'Pee')]),28),/feed_invalid/);
  const s=f.parse(src,28);
  assert.equal(s.rows.length,3);
  assert.equal(s.rows[0].value,null);
  assert.doesNotMatch(JSON.stringify(s),/never-store-this|Bath/);
  const archive=f.ctx.babyMerge_({rows:[],coverage:[]},s);
  const v=f.ctx.babyView_(archive,{birthDate:null,birthWeight:null},NOW);
  assert.equal(v.daily.find(d=>d.date==='2032-02-01').longestFeedingMinutes,180);
  assert.equal(v.daily.find(d=>d.date==='2032-02-01').milkMl,null);
  assert.equal(v.daily.find(d=>d.date==='2032-02-02').leftMinutes,5);
  assert.equal(v.timeline24h[1].minutes,9);
  assert.equal(v.timeline24h[1].amountMl,80);
  const regional=f.ctx.babyMerge_({rows:[],coverage:[]},f.parse(json(NOW,1)));
  const missing=f.ctx.babyView_(regional,{birthDate:null,birthWeight:null},NOW).daily[0];
  assert.equal(missing.status,'missing');assert.equal(missing.milkMl,null);
});
test('6回の体重、同日2件なら最終測定、出生値・最低値・前回の差分と増加率',()=>{
  const f=fixture(), dates=['2032-01-16','2032-01-19','2032-01-23','2032-01-27','2032-01-31','2032-02-02'];
  const kg=[2.532,2.415,2.517,2.613,2.729,2.778];
  const rs=dates.flatMap((d,i)=>i===5?[r('early',Date.parse(d+'T09:00:00+09:00'),'Weight',2.760,'kg'),r('w5',Date.parse(d+'T11:00:00+09:00'),'Weight',kg[i],'kg')]:[r('w'+i,Date.parse(d+'T11:00:00+09:00'),'Weight',kg[i],'kg')]);
  const v=f.ctx.babyWeights_(f.parse(json(NOW,28,rs),28).rows,{birthDate:dates[0],birthWeight:2532},NOW);
  assert.equal(v.weights.length,6);
  assert.equal(v.weight.kg,2.778);
  assert.equal(v.weight.changeFromBirthG,246);
  assert.equal(v.weight.fromBirthGPerDay,14.5);
  assert.equal(v.weight.fromMinimumGPerDay,25.9);
  assert.equal(v.weight.fromPreviousGPerDay,24.5);
  assert.equal(v.weights[1].deltaG,-117);
});
test('state・tick、120秒キャッシュ、404・6h警告、シートにメモやURLを残さない',()=>{
  const f=fixture();f.config([['baby_mode','postpartum'],['feed_expires_on','2032-02-03']]);
  f.installFeed(1);f.installFeed(28);
  f.gas.payloads[1]=json(NOW,1,[{...r('feed1',NOW-3*hour,'Formula',62,'ml'),memo:'private-memo-never-save'}]);
  f.gas.payloads[28]=json(NOW,28,[r('milk',NOW-3*day,'Formula',25,'ml')]);
  let s=f.api();assert.equal(s.sections.baby.data.last24h.milkMl,62);assert.equal(s.sections.baby.data.feedExpiresInDays,1);assert.equal(f.gas.calls,1);
  f.api();assert.equal(f.gas.calls,1);
  f.ctx.tick();assert.equal(f.gas.calls,2);
  assert.ok(f.sheets.has('baby_records')&&f.sheets.has('baby_daily'));
  assert.doesNotMatch(JSON.stringify([...f.sheets.values()]),/private-memo|not-a-real-value|feed1/);
  f.gas.now+=60000;
  f.ctx.tick();assert.equal(f.gas.calls,2);
  f.gas.now+=2*60000; f.gas.status=404;
  s=f.api();assert.equal(s.sections.baby.status,'stale');assert.equal(s.sections.baby.data.message,'ぴよログのURLの更新が必要');
  assert.equal(s.sections.baby.data.last24h.milkMl,62);
  f.gas.now+=7*hour;f.gas.throwFetch=true;
  s=f.api();assert.equal(s.sections.baby.data.warning,true);
  assert.doesNotMatch(JSON.stringify(s),/not-a-real-value/);
});
test('公式ぴよログ例を読み、母乳の左右・ミルク・おむつだけを保存対象にする',{skip:!process.env.PIYOLOG_EXAMPLE_JSON},()=>{
  const f=fixture(), example=JSON.parse(readFileSync(process.env.PIYOLOG_EXAMPLE_JSON,'utf8'));
  const rows=f.parse(example).rows;
  assert.deepEqual(plain(rows.map(r=>[r.type,r.value,r.left,r.right])),[['Formula',120,null,null],['BreastFeeding',80,300,240],['Poop',null,null,null]]);
  assert.doesNotMatch(JSON.stringify(rows),/Finished the bottle|Noticed|Memo|Teeth/);
});

test('速報キャッシュ消失・未蓄積時でも最後に成功した24時間を保持、429と403は別扱い',()=>{
  const f=fixture();f.config([['baby_mode','postpartum']]);f.installFeed(1);
  f.gas.payloads[1]=json(NOW,1,[r('milk-live',NOW-hour,'Formula',39,'ml')]);
  assert.equal(f.api().sections.baby.data.last24h.milkMl,39);
  assert.ok(!f.sheets.has('baby_records'));
  f.cache.clear();f.gas.now+=2*60000;f.gas.status=429;
  const stale=f.api().sections.baby;
  assert.equal(stale.status,'stale');assert.equal(stale.data.last24h.milkMl,39);
  assert.equal(JSON.parse(f.slots.get('P5_FEED_1')).retries,1);
  f.gas.now+=3*60000;f.gas.status=403;
  f.api();
  assert.equal(JSON.parse(f.slots.get('P5_FEED_1')).retries,0);
});
