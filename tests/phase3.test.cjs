'use strict';
const {test}=require('node:test');
const {strict:assert}=require('node:assert');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createContext,runInContext}=require('node:vm');
const {createHash}=require('node:crypto');
const code=['Code.gs','Providers.gs','Trash.gs','TrashSheets.gs','TrashImport.gs'].map(n=>readFileSync(join(__dirname,'../apps-script',n),'utf8')).join('\n');
let clock=Date.parse('2030-04-01T20:00:00+09:00');
const props=new Map(), cache=new Map();
function sheet(rows){return {getLastRow:()=>rows.length,getRange:(a,b,n,m)=>({getDisplayValues:()=>rows.slice(a-1,a-1+n).map(r=>r.slice(b-1,b-1+m))})};}
const synthetic=[['日付','品目'],['2030-04-01','収集なし'],['2030-04-02','ビン、カン']];
const config=[['キー','値'],['trash_windows','[{"weekday":1,"start":"19:20","end":"07:45","items":["ビン"]}]']];
const c=createContext({
  Date:class extends Date{static now(){return clock;}},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  CacheService:{getScriptCache:()=>({get:k=>cache.has(k)&&cache.get(k)[1]>clock?cache.get(k)[0]:null,put:(k,v,ttl)=>cache.set(k,[v,clock+ttl*1000]),remove:k=>cache.delete(k)})},
  Utilities:{computeDigest:(_,v)=>createHash('sha256').update(v).digest(),DigestAlgorithm:{SHA_256:'sha256'},base64EncodeWebSafe:v=>v.toString('base64url'),newBlob:v=>({getBytes:()=>Buffer.from(v)})},
  ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>s})},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  SpreadsheetApp:{openById:()=>({getSheetByName:n=>n==='trash_city'?sheet(synthetic):n==='config'?sheet(config):null})}
});
runInContext(code,c);
const rules=c.trashRules_(JSON.stringify([
  {weekday:1,start:'19:20',end:'07:45',items:['ビン','古布']},
  {weekday:3,start:'17:15',end:'06:30',items:['有害'],whenCollected:['有害']},
  {weekday:5,start:'18:45',end:'07:30',items:['カン']}
]));
const start='2030-04-01';
const city={'2030-04-01':[],'2030-04-02':['ビン','カン'],'2030-04-03':['ペットボトル'],'2030-04-04':['有害'],'2030-04-06':[],
  '2030-04-09':[],'2030-04-11':['ペットボトル'],'2030-04-13':['カン']};
const input={city,rules,overrides:[]};
function view(s,i=input){return JSON.parse(JSON.stringify(c.trashView_(i,Date.parse(s+'+09:00'))));}
test('月曜開始・翌朝まで、開始を含み締切を含まない・市と共通する品目のみ',()=>{
  const before=view('2030-04-01T19:19:59');
  assert.equal(before.now,null);
  assert.equal(before.next.collectionDate,'2030-04-02');
  const at=view('2030-04-01T19:20:00');
  assert.deepEqual(at.now.items,['ビン']);
  assert.equal(at.now.end,'2030-04-01T22:45:00.000Z');
  assert.equal(at.upcoming.length,14);
  assert.deepEqual(view('2030-04-02T07:44:59').now.items,['ビン']);
  assert.equal(view('2030-04-02T07:45:00').now,null);
});
test('隔週枠は収集が対応する週だけ・臨時収集と許可外の区別',()=>{
  const v=view('2030-04-01T20:00:00');
  assert.deepEqual(v.upcoming.find(d=>d.date==='2030-04-03').windows[0].items,['有害']);
  assert.equal(v.upcoming.find(d=>d.date==='2030-04-10').windows.length,0);
  assert.ok(v.notices.some(n=>n.date==='2030-04-03'&&n.type==='no_window'&&!n.detailOnly));
  assert.ok(v.notices.some(n=>n.date==='2030-04-02'&&n.type==='not_allowed'&&n.detailOnly&&n.items[0]==='カン'));
});
test('年末年始をまたぐ収集休止と未設定を区別',()=>{
  const i={city:{'2030-12-31':[],'2031-01-01':[]},rules:c.trashRules_('[{"weekday":2,"start":"19:20","end":"07:45","items":["ビン"]}]'),overrides:[]};
  let v=view('2030-12-31T22:00:00',i);
  assert.equal(v.now,null);
  assert.equal(v.message,'市の収集なし');
  assert.ok(v.notices.some(n=>n.date==='2031-01-01'&&n.type==='no_collection'));
  assert.equal(view('2031-01-02T01:00:00',i).message,'市のデータ未設定');
});
test('上書きは通常枠より優先・メモ・取り消し・年またぎ',()=>{
  const i={...input,overrides:c.trashOverrideRows_([['2030-04-01','18:10','22:15','古布','架空の臨時案内']])};
  const v=view('2030-04-01T18:20:00',i);
  assert.deepEqual(v.now.items,['古布']);
  assert.ok(v.notices.some(n=>n.type==='override'&&n.message==='架空の臨時案内'));
  assert.ok(!v.notices.some(n=>n.type==='no_window'&&n.date==='2030-04-02'));
  assert.equal(view('2030-04-01T20:00:00',{...input,overrides:c.trashOverrideRows_([['2030-04-01','','','','取り消し']])}).now,null);
  assert.throws(()=>c.trashOverrideRows_([['2030-04-01','18:00','','','']]));
  const t={...input,overrides:c.trashOverrideRows_([['2030-12-31','22:00','06:30','古布','年末見本']])};
  assert.deepEqual(view('2031-01-01T01:00:00',t).now.items,['古布']);
});
test('state でごみデータを返し、キャッシュ中も時刻で再判定する',()=>{
  const key='A'.repeat(32);
  props.clear();cache.clear();props.set('API_SHARED_TOKEN',key);
  const get=()=>JSON.parse(c.doGet({parameters:{action:['state'],k:[key]}})).sections;
  assert.equal(get().trash.data.message,'市のデータ未設定');
  props.set('SPREADSHEET_ID','fiction-fixture');
  clock=Date.parse('2030-04-01T19:19:00+09:00');
  assert.equal(get().trash.data.now,null);
  clock=Date.parse('2030-04-01T19:23:00+09:00');
  assert.deepEqual(get().trash.data.now.items,['ビン']);
  assert.equal(get().trash.status,'ok');
  assert.equal(get().weather.status,'error');
  assert.equal(get().calendar.status,'error');
});
function fixture(){
  let month=-1,s='令和11年度　2029年度版\n調布市ごみリサイクルカレンダー\n第4地区(見本)\n';
  for(let d=Date.UTC(2029,3,1);d<Date.UTC(2030,3,1);d+=86400000){
    const t=new Date(d),m=t.getUTCMonth(),w=t.getUTCDay();
    if(m!==month){month=m;s+='令和'+(t.getUTCFullYear()-2018)+'年　'+(m+1)+'月\n';}
    if(w!==0&&w!==6)s+=t.getUTCDate()+'日\t'+'日月火水木金土'[w]+'曜日　'+(t.getUTCDate()===1?'収集なし':'古紙・古布')+'\n';
  }
  return s;
}
test('市の年度データ12か月を解析・空欄補完・欠損や曜日違いを拒否',()=>{
  const f=fixture(), rows=Array.from(c.parseTrashCity_(f,2029,4));
  assert.equal(rows.length,365);
  assert.equal(rows[0][0],'2029-04-01'); assert.equal(rows[0][1],'収集なし');
  assert.equal(rows[1][1],'古紙、古布');
  assert.equal(rows[364][0],'2030-03-31');
  assert.throws(()=>c.parseTrashCity_(f.replace(/2日\t月曜日.*\n/,''),2029,4),/missing_weekday/);
  assert.throws(()=>c.parseTrashCity_(f.replace('月曜日','火曜日'),2029,4),/source_date/);
  assert.throws(()=>c.parseTrashCity_(f,2029,3),/source_header/);
});
test('公式原本の365日と年末の代表日を確認',{skip:!process.env.CITY_TRASH_TXT},()=>{
  const actual=readFileSync(process.env.CITY_TRASH_TXT,'utf8');
  const rows=Array.from(c.parseTrashCity_(actual,2026,4));
  assert.equal(rows.length,365);
  const map=Object.fromEntries(rows);
  assert.equal(map['2026-04-01'],'古紙、古布');
  assert.equal(map['2026-12-29'],'燃やせるごみ');
  assert.equal(map['2026-12-30'],'ペットボトル');
  assert.equal(map['2026-12-31'],'収集なし');
  assert.equal(map['2027-01-01'],'収集なし');
  assert.equal(map['2027-03-31'],'古紙、古布');
});

test('取り込みは検証後に一括書き込みし、対象年度以外・既存の上書きを変更しない',()=>{
  const days=[['日付','品目'],['2026-04-01','カン'],['2025-11-03','収集なし']];
  const writes=[],preserved=new Map();
  const sh=(rows,name)=>({getLastRow:()=>rows.length,getMaxRows:()=>1000,getMaxColumns:()=>10,
    getRange:(r,col,n,m)=>({
      getDisplayValues:()=>rows.slice(r-1,r-1+n).map(v=>v.slice(col-1,col-1+m)),
      setNumberFormat:value=>assert.equal(value,'@'),
      setValues:all=>{writes.push(name);preserved.set(name,all);rows.splice(0,rows.length,...all);}
    })});
  const tok='test-sheet-only';
  props.set('SPREADSHEET_ID',tok);
  c.LockService.getScriptLock=()=>({tryLock:()=>true,waitLock:()=>{},releaseLock:()=>{}});
  CacheServiceForImport();
  const book={getSheetByName:n=>n==='trash_city'?sh(days,n):n==='config'?sh(config,n):null,
    insertSheet:n=>sh([],n)};
  const api=c.SpreadsheetApp;
  const open=api.openById;
  api.openById=id=>{assert.equal(id,tok);return book;};
  api.flush=()=>{};
  const f=fixture().replaceAll('2029年度版','2026年度版');
  c.UrlFetchApp={fetch:()=>({getResponseCode:()=>200,getContentText:()=>f})};
  try {
    assert.throws(()=>c.importTrashCity());
    assert.deepEqual(writes,[]);
    c.UrlFetchApp.fetch=()=>({getResponseCode:()=>200,getContentText:()=>officialFixture2026()});
    assert.equal(c.previewTrashCityImport().written,false);
    assert.deepEqual(writes,[]);
    assert.equal(c.importTrashCity().written,true);
    assert.deepEqual(writes,['trash_city']);
    assert.equal(days.length,367);
    assert.deepEqual(Array.from(days[1]),['2025-11-03','収集なし']);
    assert.deepEqual(Array.from(days[2]),['2026-04-01','古紙、古布']);
    assert.ok(c.auditTrashAlignment().count>0);
    assert.ok(preserved.get('trash_audit').some(r=>r[1]==='排出時間帯なし'));
  } finally {api.openById=open;}
  function CacheServiceForImport(){
    const cacheService=c.CacheService.getScriptCache();
    c.CacheService.getScriptCache=()=>({...cacheService,removeAll:keys=>{keys.forEach(k=>cache.delete(k));}});
  }
  function officialFixture2026(){
    let month=-1,s='令和8年度　2026年度版\n調布市ごみリサイクルカレンダー\n第4地区(見本)\n';
    for(let d=Date.UTC(2026,3,1);d<Date.UTC(2027,3,1);d+=86400000){
      const t=new Date(d),m=t.getUTCMonth(),w=t.getUTCDay();
      if(m!==month){month=m;s+='令和'+(t.getUTCFullYear()-2018)+'年　'+(m+1)+'月\n';}
      if(w!==0&&w!==6)s+=t.getUTCDate()+'日\t'+'日月火水木金土'[w]+'曜日　'+(t.getUTCDate()===1&&d!==Date.UTC(2026,3,1)?'収集なし':'古紙・古布')+'\n';
    }
    return s;
  }
});
