// 外部POSTと製品画面は同じ認証・操作許可リストを通る。
function apiState(k) {
  try{
    const props=PropertiesService.getScriptProperties();
    if(!authorized_(k,props.getProperty('API_SHARED_TOKEN')))return {error:'unauthorized'};
    return state_(Date.now(),props);
  }catch(_){return {error:'temporarily_unavailable'};}
}
function apiRemo(body) {
  try{return remoCommand_(body,Date.now(),PropertiesService.getScriptProperties());}
  catch(_){return {error:'temporarily_unavailable'};}
}
function remoPost_(e) {
  const p=e&&e.postData;
  if(!p||typeof p.type!=='string'||!/^text\/plain(?:\s*;|$)/i.test(p.type)||typeof p.contents!=='string'||p.contents.length>2000)
    return {error:'invalid_body'};
  try{return apiRemo(JSON.parse(p.contents));}catch(_){return {error:'invalid_body'};}
}
function remoCommand_(body,now,props) {
  if(!remoObject_(body)||!authorized_(body.k,props.getProperty('API_SHARED_TOKEN')))return {error:'unauthorized'};
  if(body.action!=='remo')return {error:'unsupported_action'};
  if(Object.keys(body).some(k=>!['k','action','room','appliance','command','value','requestId'].includes(k))||
    !remoSlug_(body.room)||!remoSlug_(body.appliance)||typeof body.command!=='string'||body.command.length>16||
    !/^[a-zA-Z0-9_-]{12,64}$/.test(body.requestId||'')||typeof body.requestId!=='string'||
    (body.value!==undefined&&(typeof body.value!=='string'||body.value.length>16)))return {error:'invalid_command'};
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(500))return {error:'busy'};
  try{
    const ctx=remoConfig_(props,now),room=ctx.rooms.find(r=>r.id===body.room),item=room&&room.appliances.find(a=>a.id===body.appliance);
    if(!item)return {error:'not_allowed'};
    if(item.type==='ac'?!['powerOn','powerOff','temperature','mode'].includes(body.command):
      !item.buttons.some(b=>b.key===body.command))return {error:'not_allowed'};
    if(!['temperature','mode'].includes(body.command)&&body.value!==undefined)return {error:'invalid_command'};
    const ledger=(remoSaved_(props,'P4_REMO_REQUESTS')||[]).filter(e=>now-e.at<600000);
    const hashed=remoHash_(body.requestId);
    if(ledger.some(e=>e.id===hashed))return {error:'duplicate_request'};
    const inv=remoCache_(props,ctx,'remo',now,true);
    if(inv.error)throw inv.error;
    if(inv.section.status!=='ok'||!inv.entry||now-inv.entry.at>=REMO.applianceTtl*1000)return {error:'configuration_unavailable'};
    const a=inv.entry.data.find(r=>r.id===room.id).appliances.find(d=>d.id===item.id);
    if(!a.available)return {error:'not_allowed'};
    let path,form={};
    if(a.type==='ac'){
      path='/1/appliances/'+encodeURIComponent(a.applianceId)+'/aircon_settings';
      form=remoAcForm_(a.ac,body.command,body.value);
    }else{
      const b=a.buttons.find(v=>v.key===body.command);
      if(!b)return {error:'not_allowed'};
      if(b.signalId)path='/1/signals/'+encodeURIComponent(b.signalId)+'/send';
      else {path='/1/appliances/'+encodeURIComponent(a.applianceId)+'/'+a.type;form.button=b.preset;}
    }
    // 結果不明の場合も、同じ要求を勝手に再送しない。
    if(ledger.length>=65)return {error:'busy'};
    ledger.push({id:hashed,at:now});
    props.setProperty('P4_REMO_REQUESTS',JSON.stringify(ledger));
    remoCall_(props,ctx,now,'post',path,form);
    // 次の取得では、送った設定を Nature のAPI上で照合する。物理状態は断定しない。
    const fresh=inv.entry;
    if(a.type==='ac'){
      fresh.at=Math.min(fresh.at,now-REMO.applianceTtl*1000);
      remoStore_(props,'P4_APPLIANCE_SNAPSHOT',fresh);
    }
    return {result:'sent',confirmed:false,sentAt:new Date(now).toISOString()};
  }catch(e){
    const error=['rate_limited','not_configured','configuration_unavailable','upstream_unavailable','delivery_unknown','invalid_command'].includes(e.message)?e.message:'temporarily_unavailable';
    return e.retryAfter?{error,retryAfterSeconds:e.retryAfter}:{error};
  }finally{lock.releaseLock();}
}
function remoAcForm_(ac,command,v) {
  const mode=command==='mode'?v:ac.mode;
  if(!remoOwn_(ac.options,mode))throw remoError_('invalid_command');
  const valid=ac.options[mode], temps=valid.temp;
  let t=command==='temperature'?v:ac.temp;
  if(command==='temperature'&&(!t||!temps.includes(t)))throw remoError_('invalid_command');
  const keep=(value,choices)=>choices.includes(value)?value:choices.includes('')||!choices.length?'':choices[0];
  if(!temps.includes(t)){
    // モード切替で現在値が無効なら、選択できる温度の中から最も近い値にする。
    const numbers=temps.filter(x=>x!==''),target=Number(ac.temp);
    t=numbers.length&&!Number.isNaN(target)&&ac.temp!==''?
      numbers.sort((a,b)=>Math.abs(Number(a)-target)-Math.abs(Number(b)-target))[0]:keep(t,temps);
  }
  return {button:command==='powerOff'?'power-off':'',operation_mode:mode,temperature:t,temperature_unit:ac.unit,
    air_volume:keep(ac.vol,valid.vol),air_direction:keep(ac.dir,valid.dir),air_direction_h:keep(ac.dirh,valid.dirh)};
}
