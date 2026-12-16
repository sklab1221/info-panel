// Nature Remo Cloud API: 実機識別子とBearerはサーバー内にとどめる。
const REMO = Object.freeze({
  origin:'https://api.nature.global', ttl:60, applianceTtl:60, cacheKey:'P4_REMO_CONFIG',
  actions:{light:{power:'電源切替',powerOn:'点灯',powerOff:'消灯'},tv:{power:'電源切替',powerOn:'電源オン',powerOff:'電源オフ',volumeUp:'音量＋',volumeDown:'音量−'}},
  modes:{cool:'冷房',warm:'暖房',dry:'除湿',auto:'自動',blow:'送風'}
});
function remoError_(code,delay) {
  const e=new Error(code);
  if(delay)e.retryAfter=delay;
  return e;
}
function remoObject_(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function remoOwn_(v,k){return Object.prototype.hasOwnProperty.call(v,k);}
function remoSlug_(s){return typeof s==='string'&&/^[a-z][a-z0-9_-]{0,31}$/.test(s)&&!['constructor','prototype'].includes(s);}
function remoId_(s){return typeof s==='string'&&/^[a-z0-9_-]{3,128}$/i.test(s);}
function remoName_(s){return typeof s==='string'&&s.trim()&&s.length<=40&&!/[\x00-\x1F]/.test(s);}
function remoHash_(s){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s));}
function remoConfig_(props,now) {
  const id=props.getProperty('SPREADSHEET_ID'), token=props.getProperty('NATURE_REMO_TOKEN');
  if(!id||!token||!(/^[A-Za-z0-9._~+\/=-]{16,512}$/).test(token))throw remoError_('not_configured');
  const owner=remoHash_(id+'|'+token),cache=CacheService.getScriptCache();
  const key=REMO.cacheKey+':'+owner;
  let record;
  try{record=JSON.parse(cache.get(key));}catch(_){}
  if(record&&now-record.at<60000)return {owner,token,...record};
  try {
    const book=SpreadsheetApp.openById(id);
    const rows=trashRows_(trashSheet_(book,'config',TRASH.config,false),TRASH.config).filter(r=>r[0]==='remo_rooms');
    if(rows.length!==1)throw remoError_('not_configured');
    const raw=rows[0][1],rooms=remoParseConfig_(JSON.parse(raw));
    record={rooms,at:now,config:remoHash_(raw)};
    try{cache.put(key,JSON.stringify(record),60);}catch(_){}
    return {owner,token,...record};
  }catch(e){
    if(e.message==='not_configured')throw e;
    throw remoError_('configuration_unavailable');
  }
}
function remoParseConfig_(rooms) {
  if(!Array.isArray(rooms)||!rooms.length||rooms.length>6)throw Error('remo_config');
  const slugs=new Set(),devices=new Set(),appliances=new Set();
  return rooms.map(r=>{
    if(!remoObject_(r)||!remoSlug_(r.id)||!remoName_(r.name)||!remoId_(r.deviceId)||slugs.has(r.id)||devices.has(r.deviceId)||
      !Array.isArray(r.appliances)||r.appliances.length>5)throw Error('remo_room');
    slugs.add(r.id);devices.add(r.deviceId);
    return {id:r.id,name:r.name,deviceId:r.deviceId,appliances:r.appliances.map(a=>{
      if(!remoObject_(a)||!remoSlug_(a.id)||!remoName_(a.name)||!remoId_(a.applianceId)||slugs.has(a.id)||appliances.has(a.applianceId)||
        !['ac','light','tv'].includes(a.type))throw Error('remo_appliance');
      slugs.add(a.id);appliances.add(a.applianceId);
      const buttons=[];
      if(a.type!=='ac'){
        if(!remoObject_(a.buttons))throw Error('remo_buttons');
        for(const [key,map] of Object.entries(a.buttons)){
          if(!remoOwn_(REMO.actions[a.type],key)||!remoObject_(map)||Object.keys(map).length!==1)throw Error('remo_button');
          if(!remoId_(map.signalId)&&!(typeof map.preset==='string'&&/^[a-z0-9_-]{1,48}$/i.test(map.preset)))throw Error('remo_button');
          buttons.push({key,signalId:map.signalId,preset:map.preset});
        }
      }
      return {id:a.id,name:a.name,type:a.type,applianceId:a.applianceId,buttons};
    })};
  });
}
function remoBudget_(props,now) {
  const key='P4_REMO_RATE';
  let s;
  try{s=JSON.parse(props.getProperty(key));}catch(_){}
  if(!s)s={times:[],blocked:0};
  const times=s.times.filter(t=>Number.isFinite(t)&&t>now-300000).sort((a,b)=>a-b);
  const minute=times.filter(t=>t>now-60000);
  const next=Math.max(s.blocked||0,times.length>=30?times[0]+300000:0,minute.length>=10?minute[0]+60000:0);
  if(next>now)throw remoError_('rate_limited',Math.ceil((next-now)/1000));
  times.push(now);
  props.setProperty(key,JSON.stringify({times,blocked:0}));
}
function remoReset_(headers,now) {
  const read=name=>{
    const k=Object.keys(headers).find(k=>k.toLowerCase()===name);
    return k===undefined?'':String(headers[k]);
  };
  const epoch=Number(read('x-rate-limit-reset'))*1000, raw=read('retry-after');
  const retry=raw&&/^\d+$/.test(raw)?now+Number(raw)*1000:Date.parse(raw);
  return Math.max(now+1000,epoch>now?epoch:0,retry>now?retry:0,epoch>now||retry>now?0:now+60000);
}
function remoCall_(props,ctx,now,method,path,form) {
  remoBudget_(props,now); // 共有ロック内で、読み取りと家電操作に同じ予算を適用。
  const options={method,headers:{Authorization:'Bearer '+ctx.token},muteHttpExceptions:true,followRedirects:false};
  if(method==='post'){
    options.contentType='application/x-www-form-urlencoded';
    options.payload=Object.keys(form).map(k=>k+'='+encodeURIComponent(form[k])).join('&');
  }
  let response;
  try{response=UrlFetchApp.fetch(REMO.origin+path,options);}
  catch(_){throw remoError_(method==='post'?'delivery_unknown':'upstream_unavailable');}
  const code=response.getResponseCode();
  if(code===429){
    const until=remoReset_(response.getAllHeaders(),now);
    const s=JSON.parse(props.getProperty('P4_REMO_RATE'));
    props.setProperty('P4_REMO_RATE',JSON.stringify({times:s.times,blocked:until}));
    throw remoError_('rate_limited',Math.ceil((until-now)/1000));
  }
  if(code<200||code>=300)throw remoError_(method==='post'&&(code>=500||code<400)?'delivery_unknown':'upstream_unavailable');
  if(method==='post')return null;
  try{const result=JSON.parse(response.getContentText());if(Array.isArray(result))return result;}catch(_){}
  throw remoError_('upstream_unavailable');
}
function remoSaved_(props,name) {
  try{return JSON.parse(props.getProperty(name));}catch(_){return null;}
}
function remoStore_(props,name,value) {
  const json=JSON.stringify(value);
  try{if(Utilities.newBlob(json).getBytes().length<=8500)props.setProperty(name,json);else props.deleteProperty(name);}catch(_){}
}
function remoReading_(e,now,min,max) {
  const at=e&&Date.parse(e.created_at);
  if(!e||!Number.isFinite(e.val)||!Number.isFinite(at)||at>now+120000||e.val<min||e.val>max)return null;
  return {val:e.val,at:new Date(at).toISOString()};
}
function remoRooms_(ctx,devices,now,prior) {
  let incomplete=false;
  const rooms=ctx.rooms.map(r=>{
    const device=devices.find(d=>d&&d.id===r.deviceId),events=device&&device.newest_events||{};
    const t=remoReading_(events.te,now,-50,85),h=remoReading_(events.hu,now,0,100);
    if(!t){
      incomplete=true;
      const old=(prior||[]).find(p=>p.id===r.id);
      return old?{...old,stale:true}:{id:r.id,name:r.name,temperature:null,updatedAt:null};
    }
    const humidity=h?{humidity:h.val,humidityUpdatedAt:h.at}:{};
    return {id:r.id,name:r.name,temperature:t.val,updatedAt:t.at,...humidity};
  });
  return {rooms,incomplete};
}
function remoOptions_(map,key) {
  const a=map&&map[key];
  return Array.isArray(a)?a.filter(s=>typeof s==='string'&&s.length<=24):[];
}
function remoAc_(row) {
  const air=row.aircon,settings=row.settings,modes=air&&air.range&&air.range.modes;
  if(!settings||!remoObject_(modes)||!['c','f'].includes(air.tempUnit)||
    !remoOwn_(REMO.modes,settings.mode)||!remoOwn_(modes,settings.mode)||
    !['','power-off'].includes(settings.button))return null;
  const unit=air.tempUnit;
  const options={};
  for(const k of Object.keys(REMO.modes)){
    if(!remoOwn_(modes,k))continue;
    const m=modes[k], temp=remoOptions_(m,'temp').filter(s=>s===''||/^(?:\d{1,2})(?:\.[05])?$/.test(s));
    if(!temp.length)continue; // 不明な機種・モードを推測で制御しない。
    options[k]={temp,vol:remoOptions_(m,'vol'),dir:remoOptions_(m,'dir'),dirh:remoOptions_(m,'dirh')};
  }
  if(!options[settings.mode]||!options[settings.mode].temp.includes(settings.temp))return null;
  return {mode:settings.mode,temp:settings.temp,unit,button:settings.button,options,
    vol:typeof settings.vol==='string'?settings.vol:'',dir:typeof settings.dir==='string'?settings.dir:'',
    dirh:typeof settings.dirh==='string'?settings.dirh:''};
}
function remoAppliances_(ctx,rows) {
  return ctx.rooms.map(r=>({id:r.id,name:r.name,appliances:r.appliances.map(a=>{
    const row=rows.find(x=>x&&x.id===a.applianceId&&x.device&&x.device.id===r.deviceId);
    if(!row)return {...a,available:false};
    if(a.type==='ac'){
      const ac=remoAc_(row);
      return {...a,available:Boolean(ac),ac};
    }
    const presets=row[a.type]&&Array.isArray(row[a.type].buttons)?row[a.type].buttons:[];
    const signals=Array.isArray(row.signals)?row.signals:[];
    const buttons=a.buttons.filter(b=>b.signalId?signals.some(s=>s&&s.id===b.signalId):presets.some(s=>s&&s.name===b.preset));
    return {...a,buttons,available:Boolean(buttons.length)};
  })}));
}
function remoPublic_(inventory) {
  return inventory.map(r=>({id:r.id,name:r.name,appliances:r.appliances.map(a=>{
    const buttons=a.type==='ac'?(a.ac?[
      {id:'powerOn',name:'運転開始'},{id:'powerOff',name:'停止'},
      ...Object.keys(a.ac.options).map(k=>({id:'mode',value:k,name:REMO.modes[k]})),
      ...a.ac.options[a.ac.mode].temp.filter(v=>v!=='').map(v=>({id:'temperature',value:v,name:v+'°'+a.ac.unit.toUpperCase()}))
    ]:[]):a.buttons.map(b=>({id:b.key,name:REMO.actions[a.type][b.key]}));
    return {id:a.id,name:a.name,type:a.type,available:a.available,buttons,
      ...(a.ac?{settings:{mode:a.ac.mode,temperature:a.ac.temp||null,unit:a.ac.unit,power:a.ac.button!=='power-off'}}:{})};
  })}));
}
function remoCache_(props,ctx,kind,now,refresh) {
  const name=kind==='room'?'P4_ROOM_SNAPSHOT':'P4_APPLIANCE_SNAPSHOT';
  const identity=ctx.owner+':'+ctx.config;
  const snapshot=remoSaved_(props,name);
  let entry=snapshot&&snapshot.identity===identity?snapshot:null;
  const ttl=(kind==='room'?REMO.ttl:REMO.applianceTtl)*1000;
  const fail='p4:retry:'+kind+':'+identity;
  const cache=CacheService.getScriptCache();
  let failed=false;
  try{failed=Boolean(cache.get(fail));}catch(_){}
  let error=null;
  if(refresh&&(!entry||now-entry.at>=ttl)&&!failed) {
    try{
      const rows=remoCall_(props,ctx,now,'get',kind==='room'?'/1/devices':'/1/appliances');
      const data=kind==='room'?remoRooms_(ctx,rows,now,entry&&entry.data.rooms):remoAppliances_(ctx,rows);
      entry={identity,at:now,data};
      remoStore_(props,name,entry);
    }catch(e){
      error=e;
      failed=true;
      try{cache.put(fail,'1',60);}catch(_){}
    }
  }
  const old=entry&&now-entry.at>=ttl*2;
  let available=false, data=null;
  if(entry&&kind==='room'){data={rooms:entry.data.rooms};available=data.rooms.some(r=>r.temperature!==null);}
  if(entry&&kind==='remo'){data={rooms:remoPublic_(entry.data)};available=true;}
  const status=!available?'error':failed||old||(kind==='room'&&entry.data.incomplete)?'stale':'ok';
  return {section:{status,updatedAt:entry&&available?new Date(entry.at).toISOString():null,data},entry,error};
}
function remoSections_(props,now) {
  let ctx;
  try{ctx=remoConfig_(props,now);}
  catch(e){
    // 設定を読めない時は前の構成を操作に使わない。表示は同じ所有コンテキストの直前値まで。
    const key=props.getProperty('SPREADSHEET_ID'),token=props.getProperty('NATURE_REMO_TOKEN');
    const owner=key&&token?remoHash_(key+'|'+token):null;
    const read=(type)=>{
      const saved=owner&&e.message!=='not_configured'&&remoSaved_(props,type==='room'?'P4_ROOM_SNAPSHOT':'P4_APPLIANCE_SNAPSHOT');
      if(saved&&saved.identity.startsWith(owner+':'))return {
        status:'stale',updatedAt:new Date(saved.at).toISOString(),
        data:type==='room'?{rooms:saved.data.rooms}:{rooms:remoPublic_(saved.data)}
      };
      return {status:'error',updatedAt:null,data:null};
    };
    return {room:read('room'),remo:read('remo')};
  }
  const lock=LockService.getScriptLock(), acquired=lock.tryLock(400);
  try{
    return {room:remoCache_(props,ctx,'room',now,acquired).section,remo:remoCache_(props,ctx,'remo',now,acquired).section};
  }finally{if(acquired)lock.releaseLock();}
}
