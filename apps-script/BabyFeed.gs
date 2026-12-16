// フィードURL自体が認証情報。例外、ログ、ブラウザ、シートにURLを出さない。
function babyFeedUrl_(props,span) {
  const url=props.getProperty(span===1?'PIYOLOG_FEED_URL_24H':'PIYOLOG_FEED_URL_28D');
  if(!url)return null;
  const prefix='/v1/feed/'+(span===1?'24h':'28d')+'/';
  const base='https://'+'feed.piyolog.com';
  if(!url.startsWith(base+prefix)||!(/^[A-Za-z0-9_-]{1,160}\/[A-Za-z0-9_-]{1,256}$/).test(url.slice((base+prefix).length)))
    throw Error('feed_url_invalid');
  return url;
}
function babyReadJSON_(props,key) {
  try{return JSON.parse(props.getProperty(key));}catch(_){return null;}
}
function babySaveLive_(props,fingerprint,snapshot,at) {
  const text=JSON.stringify(snapshot);
  if(text.length>96000)return;
  const values={},size=8000,n=Math.ceil(text.length/size), key='P5_LIVE_';
  for(let i=0;i<12;i++)values[key+i]=i<n?text.slice(i*size,(i+1)*size):'';
  values.P5_LIVE_META=JSON.stringify({fingerprint,at,n});
  props.setProperties(values);
}
function babyLiveFallback_(props) {
  const url=babyFeedUrl_(props,1), m=babyReadJSON_(props,'P5_LIVE_META');
  if(!url||!m||m.fingerprint!==babyKey_(url)||!Number.isInteger(m.n)||m.n<1||m.n>12)return null;
  try {
    const text=Array.from({length:m.n},(_,i)=>props.getProperty('P5_LIVE_'+i)||'').join('');
    const snapshot=JSON.parse(text);
    return snapshot&&snapshot.rank===1&&Array.isArray(snapshot.rows)?snapshot:null;
  }catch(_){return null;}
}
function babyFetch_(props,span,now) {
  const url=babyFeedUrl_(props,span);
  if(!url)return {error:'feed_unset'};
  const key='P5_FEED_'+span,fingerprint=babyKey_(url), cache=CacheService.getScriptCache();
  let old=babyReadJSON_(props,key);
  if(!old||old.fingerprint!==fingerprint)old={fingerprint,success:0,firstAttempt:now,lastTo:0,retries:0,next:0,error:null};
  const cacheKey='p5:snapshot:'+fingerprint;
  if(span===1)try{
    const saved=JSON.parse(cache.get(cacheKey));
    if(saved&&now-saved.fetchTime<120000)return {snapshot:saved.snapshot,updatedAt:saved.fetchTime};
  }catch(_){}
  if(now<old.next)return {error:old.error||null,updatedAt:old.success||null,snapshot:null};
  const min=span===1?120000:900000;
  props.setProperty(key,JSON.stringify({...old,next:now+min})); // 原子ロック中に予算を確保する。
  let response=null, status=0, error=null, snap=null;
  try {
    response=UrlFetchApp.fetch(url,{method:'get',muteHttpExceptions:true,followRedirects:false});
    status=response.getResponseCode();
    if(status===200){
      let decoded;
      try{decoded=JSON.parse(response.getContentText());}catch(_){throw Error('feed_invalid');}
      snap=babyParse_(decoded,span,babyKey_);
      if(snap.to<old.lastTo||snap.to>now+120000)throw Error('feed_invalid');
    }else if(status===404){
      let code;
      try{code=JSON.parse(response.getContentText()).error.code;}catch(_){}
      error=code==='feed_unavailable'?'feed_unavailable':'feed_http';
    } else if(status===413)error='feed_too_large';
    else error='feed_http';
  } catch(e){error=['feed_invalid','schema_unsupported'].includes(e.message)?e.message:'feed_http';}
  if(error){
    // 待機を挟んだ最大3回の再試行。トリガーの割当をsleepで消費せず、次の実行に回す。
    const retryable=status===0||status===429||status>=500, r=retryable?(old.retries||0)+1:0;
    const pause=retryable&&r<=3?Math.max(min,Math.pow(2,r-1)*120000)+Math.round(1500*Math.random()):Math.max(min,900000);
    props.setProperty(key,JSON.stringify({...old,error,retries:r<=3?r:0,next:now+pause}));
    return {error,snapshot:null,updatedAt:old.success||null};
  }
  props.setProperty(key,JSON.stringify({...old,error:null,retries:0,success:now,lastTo:snap.to,next:now+min}));
  try{if(span===1)babySaveLive_(props,fingerprint,snap,now);}catch(_){}
  try{
    const data=JSON.stringify({snapshot:snap,fetchTime:now});
    if(span===1&&Utilities.newBlob(data).getBytes().length<95000)cache.put(cacheKey,data,120);
  }catch(_){}
  return {snapshot:snap,updatedAt:now};
}
function babyPriorFeed_(props,span) {
  const key='P5_FEED_'+span;
  try {
    const url=babyFeedUrl_(props,span), meta=babyReadJSON_(props,key);
    return url&&meta&&meta.fingerprint===babyKey_(url)?meta:null;
  }catch(_){return null;}
}
function babyMessage_(problem) {
  return {feed_unset:'ぴよログ未設定',feed_url_invalid:'ぴよログのURLを確認してください',feed_unavailable:'ぴよログのURLの更新が必要',
    feed_too_large:'ぴよログの取得期間を短くしてください',schema_unsupported:'ぴよログのデータ仕様を確認してください',
    feed_invalid:'ぴよログのデータ形式を確認してください',feed_http:'ぴよログの取得に失敗しました',
    baby_archive_invalid:'育児記録シートの列・形式を確認してください'}[problem]||'';
}
function babySections_(now,props) {
  let cfg;
  try{cfg=babyConfig_(props);}catch(_){return {babyMode:'pregnancy',pregnancy:{status:'error',updatedAt:null,data:null}};}
  if(cfg.mode==='pregnancy'){
    const data=pregnancyView_(cfg,now);
    return {babyMode:'pregnancy',pregnancy:{status:data?'ok':'error',updatedAt:data?new Date(now).toISOString():null,data}};
  }
  const lock=LockService.getScriptLock(),acquired=lock.tryLock(350);
  let f={snapshot:null}, archive={rows:[],coverage:[]};
  try {
    if(acquired)try{f=babyFetch_(props,1,now);}catch(_){f={error:'feed_url_invalid'};}
    try{archive=babyArchive_(cfg);}catch(e){if(!f.error)f.error=e.message;}
  }finally{if(acquired)lock.releaseLock();}
  let live=f.snapshot;
  if(!live)try{live=babyLiveFallback_(props);}catch(_){}
  const shortEnd=archive.coverage.filter(p=>p[2]===1).reduce((n,p)=>Math.max(n,p[1]),0);
  if(live&&live.to>=shortEnd)archive=babyMerge_(archive,live);
  const meta=babyPriorFeed_(props,1), long=babyPriorFeed_(props,28);
  let configured=false;
  try{configured=Boolean(babyFeedUrl_(props,1));}catch(_){f.error='feed_url_invalid';}
  const error=f.error||meta&&meta.error||!configured&&'feed_unset'||null;
  const last=Math.max(f.updatedAt||0,meta&&meta.success||0,long&&long.success||0);
  const end=archive.coverage.reduce((n,r)=>Math.max(n,r[1]),0);
  const expiry=babyDate_(cfg.config.feed_expires_on);
  const expires=expiry===null?null:Math.round((expiry-jstMidnight_(jstDay_(now)))/SETTINGS.day);
  const data=babyView_(archive,cfg,now);
  data.feedExpiresInDays=expires;
  data.warning=Boolean(last?now-last>=BABY.alert:end?now-end>=BABY.alert:meta&&now-meta.firstAttempt>=BABY.alert);
  data.message=babyMessage_(error)||babyMessage_(long&&long.error)|| (end?'':'記録待ち');
  data.thresholds={feeding:cfg.feedingWarnMinutes,diaper:cfg.diaperWarnMinutes};
  return {babyMode:'postpartum',baby:{status:!end?'error':error||now-end>BABY.stale?'stale':'ok',
    updatedAt:!end?null:new Date(end).toISOString(),data}};
}
function babyArchiveTick_(props,now) {
  // 外部へのアクセスは既存tick内、産後＋設定済みの場合だけ。
  const key='P5_ARCHIVE_ATTEMPT';
  if(Number(props.getProperty(key)||0)>now)return;
  props.setProperty(key,String(now+BABY.archive));
  const cfg=babyConfig_(props);
  if(cfg.mode!=='postpartum')return;
  if(!babyFeedUrl_(props,1))return;
  let long=null;
  try{if(babyFeedUrl_(props,28))long=babyFetch_(props,28,now);}catch(_){}
  const short=babyFetch_(props,1,now);
  const snaps=[long&&long.snapshot,short.snapshot].filter(Boolean);
  if(!snaps.length)return;
  let archive=babyArchive_(cfg);
  for(const snapshot of snaps)archive=babyMerge_(archive,snapshot);
  babyArchiveWrite_(cfg,archive);
  babyDailyWrite_(cfg,archive,now);
}
