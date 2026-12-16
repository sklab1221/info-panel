'use strict';

const SETTINGS = Object.freeze({
  timezone:'Asia/Tokyo', offset:9*3600000, day:86400000, retry:60, tick:120000,
  providers:{weather:3600, calendar:300}
});

// ウェブアプリの入口。トークンを検証するまで個人データを読まない。
function doGet(e) {
  const p = e && e.parameters || {};
  const k = Array.isArray(p.k) && p.k.length === 1 ? p.k[0] : '';
  const action = Array.isArray(p.action) && p.action.length === 1 ? p.action[0] : '';
  try {
    if(action==='dashboard')return HtmlService.createTemplateFromFile('Dashboard').evaluate()
      .setTitle('家族のいちにち').addMetaTag('viewport','width=device-width, initial-scale=1');
    const props=PropertiesService.getScriptProperties();
    if(action==='plug'||action==='plug_status')return json_(plugGet_(p,props,action));
    if (!authorized_(k,props.getProperty('API_SHARED_TOKEN'))) return json_({error:'unauthorized'});
    if(action==='bus_full') {
      if(Object.keys(p).some(name=>!['action','k','route','dayType'].includes(name))||
        !Array.isArray(p.route)||p.route.length!==1||
        (p.dayType&&(!Array.isArray(p.dayType)||p.dayType.length!==1)))return json_({error:'invalid_request'});
      return json_(busDetailFor_(props,p.route[0],p.dayType&&p.dayType[0]));
    }
    if(action!=='state') return json_({error:'unsupported_action'});
    return json_(state_(Date.now(),props));
  } catch (_) {return json_({error:'temporarily_unavailable'});}
}
// Apps Script内に同梱した固定ファイルのみ。入力されたファイル名は使わない。
function apiBusFull(k,route,dayType) {
  try{
    const props=PropertiesService.getScriptProperties();
    if(!authorized_(k,props.getProperty('API_SHARED_TOKEN')))return {error:'unauthorized'};
    return busDetailFor_(props,route,dayType);
  }catch(_){return {error:'temporarily_unavailable'};}
}
function busDetailFor_(props,route,dayType){
  if(!['吉05','吉06','吉14','鷹66'].includes(route)||
    (dayType!==undefined&&!['weekday','saturday','holiday'].includes(dayType)))return {error:'invalid_request'};
  return busFullResponse_(Date.now(),props,route,dayType);
}
function includeBabyView_() {return HtmlService.createHtmlOutputFromFile('BabyView').getContent();}
function includeCharts_() {return HtmlService.createHtmlOutputFromFile('ChartLib').getContent();}
function doPost(e) {
  const request=plugPostRequest_(e);
  if(request) {
    try{return json_(plugRun_(request,PropertiesService.getScriptProperties()));}
    catch(_){return json_({ok:false,error:'temporarily_unavailable'});}
  }
  return json_(remoPost_(e));
}
function json_(data) {return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);}
function authorized_(provided,saved) {
  const valid=v=>typeof v==='string' && /^[A-Za-z0-9_-]{32,128}$/.test(v);
  if(!valid(provided)||!valid(saved))return false;
  let diff=provided.length^saved.length;
  for(let i=0;i<128;i++)diff|=(provided.charCodeAt(i)||0)^(saved.charCodeAt(i)||0);
  return diff===0;
}
function jstDay_(now,plus) {return new Date(now+SETTINGS.offset+(plus||0)*SETTINGS.day).toISOString().slice(0,10);}
function jstMidnight_(date) {return Date.parse(date+'T00:00:00+09:00');}
function setting_(props,key) {
  const value=props.getProperty(key);
  if(typeof value!=='string'||!value.trim())throw new Error('missing_configuration');
  return value.trim();
}
function state_(now,props) {
  const cache=CacheService.getScriptCache(), work={};
  const identity={
    weather:[props.getProperty('WEATHER_LATITUDE'),props.getProperty('WEATHER_LONGITUDE')],
    calendar:[props.getProperty('CALENDAR_ID'),jstDay_(now)]
  };
  for(const name of Object.keys(SETTINGS.providers)) {
    const identityKey='p2:'+name+':'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(identity[name])));
    const key=name==='weather'?identityKey+':'+jstDay_(now):identityKey;
    work[name]={key,identityKey,stored:'P2_'+name.toUpperCase()+'_SNAPSHOT',ttl:SETTINGS.providers[name]};
  }
  const sections={};
  // 最初のキャッシュ確認はロック不要。取得が必要な時だけ共有ロックを取る。
  for(const name of Object.keys(work))sections[name]=cached_(work[name],cache,props,now);
  if(Object.keys(sections).some(n=>!sections[n].fresh)) {
    const lock=LockService.getScriptLock();
    if(lock.tryLock(450))try {
      for(const name of Object.keys(work)) {
        const item=work[name];
        sections[name]=cached_(item,cache,props,now);
        if(sections[name].fresh)continue;
        try {
          const data=name==='weather'?weather_(now,props):calendar_(now,props);
          const rec={version:1,key:item.key,identityKey:item.identityKey,at:now,data}, payload=JSON.stringify(rec);
          try { cache.put(item.key,payload,item.ttl); } catch (_) {}
          // 予定が多数・長文の場合は1値9KB制約に合わせて分割せず、
          // 最新キャッシュを優先する。古いスナップショットで上書きしない。
          try {
            if(Utilities.newBlob(payload).getBytes().length<=8500)props.setProperty(item.stored,payload);
            else props.deleteProperty(item.stored);
          }catch (_) {}
          sections[name]={record:rec,fresh:true,failed:false};
        }catch (_) {
          sections[name].failed=true;
          try {cache.put(item.key+':retry','1',SETTINGS.retry);}catch (_) {}
        }
      }
    }finally {lock.releaseLock();}
  }
  const out={};
  for(const name of Object.keys(work)){
    const result=sections[name],r=result.record;
    out[name]=r?{status:result.failed||r.key!==work[name].key||now-r.at>work[name].ttl*2000?'stale':'ok',updatedAt:new Date(r.at).toISOString(),data:r.data}
      :{status:'error',updatedAt:null,data:null};
  }
  // ごみ出しの障害を既存の天気・予定へ波及させない。
  try {out.trash=trashResponse_(now,props);}
  catch (_) {out.trash={status:'error',updatedAt:null,data:{now:null,next:null,upcoming:[],notices:[],message:'市のデータ未設定'}};}
  // 家電の障害は以前のセクションの更新に影響させない。
  try {Object.assign(out,remoSections_(props,now));}
  catch (_) {
    out.room={status:'error',updatedAt:null,data:null};
    out.remo={status:'error',updatedAt:null,data:null};
  }
  try{out.transit=transitResponse_(now,props);}catch(_){out.transit={status:'error',updatedAt:null,data:null};}
  try{out.bus=busResponse_(now,props);}catch(_){out.bus={status:'error',updatedAt:null,data:null};}
  // フィードの失敗で天気・家電などを空にしない。
  let babyMode='pregnancy';
  try{
    const child=babySections_(now,props);
    babyMode=child.babyMode;
    if(child.baby)out.baby=child.baby;
    if(child.pregnancy)out.pregnancy=child.pregnancy;
  }catch(_){out.pregnancy={status:'error',updatedAt:null,data:null};}
  if(babyMode==='postpartum')try{
    const aiNote=aiNoteSection_(now,props);
    if(aiNote)out.aiNote=aiNote;
  }catch(_){} // 所見が読めなくても、他のセクションはそのまま表示する。
  return {generatedAt:new Date(now).toISOString(),babyMode,sections:out};
}
function cached_(item,cache,props,now) {
  const parse=raw=>{
    try {const r=JSON.parse(raw);return r&&r.version===1&&(r.key===item.key||r.identityKey===item.identityKey)&&Number.isFinite(r.at)&&r.at<=now&&r.data&&typeof r.data==='object'?r:null;}
    catch (_) {return null;}
  };
  const get=key=>{try{return cache.get(key);}catch (_){return null;}};
  const hit=parse(get(item.key));
  const record=hit||parse(props.getProperty(item.stored));
  const failed=get(item.key+':retry')==='1';
  return {record,failed,fresh:failed||Boolean(record&&record.key===item.key&&now-record.at<item.ttl*1000)};
}

// 1分ごとのトリガーに2分間のゲートをかける。この枠の中で、必要なフェーズだけを実行する。
function installTickTrigger() {
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const list=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='tick');
    if(list.length===1 && list[0].getEventType()===ScriptApp.EventType.CLOCK)return '既存のトリガーを維持しました';
    if(list.length)throw new Error('tick の既存トリガーを確認してください');
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
    return 'tick を1件作成しました';
  }finally {lock.releaseLock();}
}
function tick() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(100))return;
  try {
    const props=PropertiesService.getScriptProperties(),now=Date.now();
    if(claimTick_(props,now)){
      try{transitTick_(props,now);}catch(_){}
      try{babyArchiveTick_(props,now);}catch(_){}
    }
  }
  finally {lock.releaseLock();}
}
function claimTick_(props,now) {
  const slot=Math.floor(now/SETTINGS.tick), key='P2_LAST_TICK_SLOT';
  const previous=props.getProperty(key);
  if(previous!==null&&Number(previous)>=slot)return false;
  props.setProperty(key,String(slot));
  return true;
}
