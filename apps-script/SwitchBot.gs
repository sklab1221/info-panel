'use strict';

const PLUG = Object.freeze({
  base:'https://api.switch-bot.com/v1.1/devices/',
  type:'Plug Mini (JP)', wait:60000, last:'P6_PLUG_LAST_COMMAND_AT'
});
function plugField_(p,key) {
  return Array.isArray(p[key])&&p[key].length===1&&typeof p[key][0]==='string'?p[key][0]:'';
}
function plugGet_(p,props,action) {
  const keys=Object.keys(p);
  const invalid=keys.some(key=>!(action==='plug'?['action','state','k']:['action','k']).includes(key));
  return plugRun_({k:plugField_(p,'k'),state:plugField_(p,'state'),
    readOnly:action==='plug_status',invalid,get:true},props);
}
function plugPostRequest_(e) {
  const post=e&&e.postData;
  if(!post||typeof post.contents!=='string'||post.contents.length>4096)return null;
  let data;
  try{data=JSON.parse(post.contents);}catch(_){return null;}
  if(!data||data.action!=='plug')return null;
  const invalid=!/^text\/plain(?:\s*;|$)/i.test(post.type||'')||Boolean(e.queryString)||
    Object.keys(data).some(key=>!['action','state','k'].includes(key));
  return {k:data.k,state:data.state,invalid,readOnly:false,get:false};
}
function plugConfig_(props,write) {
  let token=props.getProperty('SWITCHBOT_TOKEN'),secret=props.getProperty('SWITCHBOT_SECRET');
  const sheetId=props.getProperty('SPREADSHEET_ID');
  if(!token||!secret||!sheetId)return null;
  token=token.trim(); secret=secret.trim();
  // 実IDは公開ファイルや受信パラメータに置かず、非公開シートの1件に固定。
  const book=SpreadsheetApp.openById(sheetId);
  const rows=trashRows_(trashSheet_(book,'config',TRASH.config,false),TRASH.config);
  const ids=rows.filter(([key])=>key==='switchbot_plug_device_id');
  const id=ids.length===1?String(ids[0][1]).trim():'';
  if(!/^[0-9A-Fa-f]{12}$/.test(id)||!token||!secret)return null;
  return {id:id.toUpperCase(),token,secret,enabled:!write||props.getProperty('SWITCHBOT_PLUG_COMMANDS_ENABLED')==='true'};
}
function plugHeaders_(cfg) {
  const t=String(Date.now()), nonce=Utilities.getUuid();
  const sign=Utilities.base64Encode(Utilities.computeHmacSha256Signature(
    cfg.token+t+nonce,cfg.secret,Utilities.Charset.UTF_8));
  return {Authorization:cfg.token,sign,t,nonce};
}
function plugCall_(cfg,isCommand,state) {
  const method=isCommand?'post':'get';
  const opts={method,headers:plugHeaders_(cfg),muteHttpExceptions:true,followRedirects:false};
  if(isCommand){
    opts.contentType='application/json; charset=utf8';
    opts.payload=JSON.stringify({command:state==='on'?'turnOn':'turnOff',parameter:'default',commandType:'command'});
  }
  try{
    const res=UrlFetchApp.fetch(PLUG.base+cfg.id+(isCommand?'/commands':'/status'),opts);
    const http=res.getResponseCode();
    if(http!==200){
      const error=http===401||http===403?'switchbot_auth_or_quota':
        http===429?'switchbot_rate_limited':http===404?'switchbot_device_not_found':'switchbot_http_error';
      return {error};
    }
    const data=JSON.parse(res.getContentText());
    if(data&&data.statusCode===100)return {body:data.body};
    const code=data&&data.statusCode;
    return {error:code===161||code===171?'switchbot_device_offline':
      code===151||code===152?'switchbot_device_not_found':
      code===160?'switchbot_command_not_supported':'switchbot_response_invalid'};
  }catch(_){return {error:'switchbot_no_valid_response'};}
}
function plugObserved_(cfg) {
  const result=plugCall_(cfg,false);
  if(result.error)return result;
  const d=result.body;
  if(!d||typeof d.deviceId!=='string'||d.deviceId.toUpperCase()!==cfg.id||d.deviceType!==PLUG.type)
    return {error:'switchbot_unexpected_device'};
  // v1.1の機種別表に power の記載なし。旧公式仕様とv1.1公開応答例に一致する値だけ読む。
  const state=typeof d.power==='string'?d.power.toLowerCase():null;
  if(state!=='on'&&state!=='off')return {error:'switchbot_power_unknown'};
  return {state};
}
function plugRun_(request,props) {
  const fail=(error,extra)=>Object.assign({ok:false,error},extra||{});
  if(!authorized_(request.k,props.getProperty('SWITCHBOT_PLUG_API_TOKEN'))||
    authorized_(request.k,props.getProperty('API_SHARED_TOKEN')))return fail('unauthorized');
  const state=request.state;
  if(request.invalid||(!request.readOnly&&state!=='on'&&state!=='off'))return fail('invalid_request');
  const cfg=plugConfig_(props,!request.readOnly);
  if(!cfg)return fail('plug_not_configured');
  if(!cfg.enabled)return fail('plug_commands_disabled');
  if(request.get&&!request.readOnly&&props.getProperty('SWITCHBOT_PLUG_DISABLE_GET')==='true')
    return fail('plug_get_disabled');
  if(request.readOnly){
    const observed=plugObserved_(cfg);
    return observed.error?fail(observed.error):{ok:true,state:observed.state};
  }

  // 操作前後の確認を直列化する。シート設定や資格情報は応答・ログに含めない。
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(150))return fail('plug_busy');
  try{
    const now=Date.now(), raw=props.getProperty(PLUG.last), last=Number(raw);
    if(raw!==null&&(!Number.isFinite(last)||now-last<PLUG.wait))return fail('plug_cooldown');
    const before=plugObserved_(cfg);
    if(before.error)return fail(before.error);
    if(before.state===state)return {ok:true,state,commandSent:false};
    // 送信前に時刻を永続化。タイムアウトや終了後に同じ操作をすぐ送り直さない。
    props.setProperty(PLUG.last,String(now));
    const command=plugCall_(cfg,true,state);
    const after=plugObserved_(cfg);
    if(command.error)return fail(command.error,{outcome:'unconfirmed',state:after.state||null});
    if(after.error||after.state!==state)
      return fail('plug_state_unconfirmed',{outcome:'unconfirmed',state:after.state||null});
    return {ok:true,state,commandSent:true};
  }finally{lock.releaseLock();}
}
