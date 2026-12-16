'use strict';

// プラグ専用プロジェクト。家庭用ダッシュボードのデータや鍵を持たない。
const PLUG=Object.freeze({base:'https://api.switch-bot.com/v1.1/devices/',type:'Plug Mini (JP)',wait:60000,last:'P6_PLUG_LAST_COMMAND_AT'});
function reply_(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);}
function doGet(){return reply_({ok:false,error:'post_required'});}
function doPost(e){
  const post=e&&e.postData;
  if(!post||e.queryString||typeof post.contents!=='string'||post.contents.length>512||
    !/^text\/plain(?:\s*;|$)/i.test(post.type||''))return reply_({ok:false,error:'invalid_request'});
  try{
    const p=JSON.parse(post.contents);
    if(!p||Array.isArray(p)||typeof p!=='object'||!['plug','plug_status'].includes(p.action))
      return reply_({ok:false,error:'invalid_request'});
    const readOnly=p.action==='plug_status';
    const keys=Object.keys(p).sort().join(',');
    if(keys!==(readOnly?'action,k':'action,k,state'))return reply_({ok:false,error:'invalid_request'});
    return reply_(plugRun_({k:p.k,state:p.state,readOnly},PropertiesService.getScriptProperties()));
  }catch(_){return reply_({ok:false,error:'invalid_request'});}
}
function authorized_(given,saved){
  const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(v);
  if(!valid(given)||!valid(saved))return false;
  let diff=given.length^saved.length;
  for(let i=0;i<128;i++)diff|=(given.charCodeAt(i)||0)^(saved.charCodeAt(i)||0);
  return diff===0;
}
function plugConfig_(props,write){
  const token=(props.getProperty('SWITCHBOT_TOKEN')||'').trim(),secret=(props.getProperty('SWITCHBOT_SECRET')||'').trim();
  const id=(props.getProperty('SWITCHBOT_PLUG_DEVICE_ID')||'').trim().toUpperCase();
  if(!token||!secret||!/^[0-9A-F]{12}$/.test(id))return null;
  return {id,token,secret,enabled:!write||props.getProperty('SWITCHBOT_PLUG_COMMANDS_ENABLED')==='true'};
}
// 所有者がエディタで手動実行する。Webからは呼べず、既存IDを上書きしない。
function bindPlugByExactName(){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('SWITCHBOT_PLUG_DEVICE_ID'))throw Error('device_already_bound');
  const token=(props.getProperty('SWITCHBOT_TOKEN')||'').trim(),secret=(props.getProperty('SWITCHBOT_SECRET')||'').trim();
  const name=(props.getProperty('SWITCHBOT_PLUG_DEVICE_NAME')||'').trim();
  if(!token||!secret||!name)throw Error('device_setup_missing');
  const result=plugCall_({token,secret},false,null,true);
  const rows=result.body&&result.body.deviceList;
  const found=Array.isArray(rows)?rows.filter(x=>x&&x.deviceName===name&&x.deviceType===PLUG.type&&typeof x.deviceId==='string'&&/^[0-9A-Fa-f]{12}$/.test(x.deviceId)):[];
  if(found.length!==1)throw Error('unique_japanese_plug_not_found');
  props.setProperty('SWITCHBOT_PLUG_DEVICE_ID',found[0].deviceId.toUpperCase());
  props.deleteProperty('SWITCHBOT_PLUG_DEVICE_NAME');
  return '対象プラグを1件登録しました。電源は操作していません。';
}
function plugHeaders_(cfg) {
  const t=String(Date.now()), nonce=Utilities.getUuid();
  const sign=Utilities.base64Encode(Utilities.computeHmacSha256Signature(
    cfg.token+t+nonce,cfg.secret,Utilities.Charset.UTF_8));
  return {Authorization:cfg.token,sign,t,nonce};
}
function plugCall_(cfg,isCommand,state,deviceList) {
  const method=isCommand?'post':'get';
  const opts={method,headers:plugHeaders_(cfg),muteHttpExceptions:true,followRedirects:false};
  if(isCommand){
    opts.contentType='application/json; charset=utf8';
    opts.payload=JSON.stringify({command:state==='on'?'turnOn':'turnOff',parameter:'default',commandType:'command'});
  }
  try{
    const res=UrlFetchApp.fetch((deviceList?PLUG.base.slice(0,-1):PLUG.base+cfg.id+(isCommand?'/commands':'/status')),opts);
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
// 受付後に電源状態の反映を待つ。遅い応答で過ぎた確認枠は飛ばす。
function plugConfirm_(cfg,wanted){
  const start=Date.now(), delays=[0,1500,3500,5500], end=5700;
  let last={};
  for(const delay of delays){
    const elapsed=Date.now()-start, wait=delay-elapsed;
    if(elapsed>=end)break;
    if(delay&&wait<0&&delay!==delays[delays.length-1])continue;
    if(wait>0)Utilities.sleep(wait);
    if(Date.now()-start>=end)break;
    last=plugObserved_(cfg);
    if(last.state===wanted||['switchbot_auth_or_quota','switchbot_rate_limited',
      'switchbot_device_not_found','switchbot_unexpected_device'].includes(last.error))break;
  }
  return last;
}
function plugRun_(request,props) {
  const fail=(error,extra)=>Object.assign({ok:false,error},extra||{});
  if(!authorized_(request.k,props.getProperty('SWITCHBOT_PLUG_API_TOKEN')))return fail('unauthorized');
  const state=request.state;
  if(request.invalid||(!request.readOnly&&state!=='on'&&state!=='off'))return fail('invalid_request');
  const cfg=plugConfig_(props,!request.readOnly);
  if(!cfg)return fail('plug_not_configured');
  if(!cfg.enabled)return fail('plug_commands_disabled');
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
    props.setProperty(PLUG.last,String(Date.now()));
    const command=plugCall_(cfg,true,state);
    const after=command.error?plugObserved_(cfg):plugConfirm_(cfg,state);
    if(command.error)return fail(command.error,{outcome:'unconfirmed',state:after.state||null});
    if(after.error||after.state!==state)
      return fail('plug_state_unconfirmed',{outcome:'unconfirmed',state:after.state||null});
    return {ok:true,state,commandSent:true};
  }finally{lock.releaseLock();}
}
