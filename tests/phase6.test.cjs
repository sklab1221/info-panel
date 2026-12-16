'use strict';
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {createHmac}=require('node:crypto');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');

const root=resolve(__dirname,'..');
const source=['Code.gs','SwitchBot.gs'].map(f=>readFileSync(resolve(root,'apps-script',f),'utf8')).join('\n');
const plugKey='x'.repeat(32), mainKey='y'.repeat(32), id='001122AABBCC';
const stamp=1797380000000;
const status=(power,extra)=>({statusCode:100,body:{deviceId:id,deviceType:'Plug Mini (JP)',power,...extra}});
function rig(replies=[],settings={}) {
  const config=settings.config||[['switchbot_plug_device_id',id]];
  const props=new Map(Object.entries({SWITCHBOT_PLUG_API_TOKEN:plugKey,API_SHARED_TOKEN:mainKey,
    SWITCHBOT_TOKEN:'dummy-auth',SWITCHBOT_SECRET:'dummy-secret',SPREADSHEET_ID:'dummy-book',
    SWITCHBOT_PLUG_COMMANDS_ENABLED:'true',...settings.props}));
  const calls=[];
  let opens=0,locked=false,n=0,now=stamp;
  const c=vm.createContext({
    Date:class extends Date{static now(){return now;}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)??null,setProperty:(k,v)=>props.set(k,v)})},
    ContentService:{MimeType:{JSON:'x'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    SpreadsheetApp:{openById:()=>{opens++;return {};}},
    trashSheet_:()=>({}),trashRows_:()=>config,TRASH:{config:['キー','値']},
    LockService:{getScriptLock:()=>({tryLock:()=>{if(settings.busy)return false;locked=true;return true;},releaseLock:()=>{locked=false;}})},
    Utilities:{Charset:{UTF_8:'UTF-8'},getUuid:()=>('00000000-0000-4000-8000-00000000000'+(++n)),
      computeHmacSha256Signature:(v,k)=>createHmac('sha256',k).update(v).digest(),base64Encode:b=>b.toString('base64')},
    UrlFetchApp:{fetch:(url,opts)=>{
      calls.push({url,opts});
      const r=replies.shift();
      if(r instanceof Error)throw r;
      return {getResponseCode:()=>r?.http??200,getContentText:()=>JSON.stringify(r?.json??r)};
    }},
    remoPost_:()=>({previous:true})
  });
  vm.runInContext(source,c);
  return {props,calls,opens:()=>opens,locked:()=>locked,advance:ms=>{now+=ms;},
    get:(state='on',k=plugKey,action='plug')=>c.doGet({parameters:{action:[action],state:[state],k:[k]}}),
    getRaw:parameters=>c.doGet({parameters}),
    inspect:()=>c.doGet({parameters:{action:['plug_status'],k:[plugKey]}}),
    post:(data,type='text/plain; charset=UTF-8',queryString='')=>c.doPost({queryString,postData:{type,contents:JSON.stringify(data)}})};
}
test('専用キーが必要。誤った鍵・重複パラメータ・不正な状態は通信もシート参照もしない',()=>{
  const r=rig();
  for(const k of [mainKey,'','wrong'.repeat(10)])assert.equal(r.get('on',k).error,'unauthorized');
  assert.equal(r.get('toggle').error,'invalid_request');
  assert.equal(r.getRaw({action:['plug'],k:[plugKey],state:['on','off']}).error,'invalid_request');
  assert.equal(r.getRaw({action:['plug'],k:[plugKey,plugKey],state:['on']}).error,'unauthorized');
  assert.equal(r.getRaw({action:['plug'],k:[plugKey],state:['on'],deviceId:[id]}).error,'invalid_request');
  assert.equal(r.opens(),0);assert.equal(r.calls.length,0);
  const reused=rig([],{props:{API_SHARED_TOKEN:plugKey}});
  assert.equal(reused.get().error,'unauthorized');assert.equal(reused.opens(),0);
});
test('操作前に機種と電源状態を確認。読み取りのみは設定直後にも使える',()=>{
  const r=rig([status('off')],{props:{SWITCHBOT_PLUG_COMMANDS_ENABLED:null}});
  assert.equal(r.get().error,'plug_commands_disabled');
  assert.deepEqual(r.inspect(),{ok:true,state:'off'});
  assert.deepEqual(r.calls.map(c=>c.opts.method),['get']);
  for(const bad of [[['switchbot_plug_device_id',id],['switchbot_plug_device_id',id]],[['switchbot_plug_device_id','../other']]]){
    const x=rig([],{config:bad});
    assert.equal(x.get().error,'plug_not_configured');assert.equal(x.calls.length,0);
  }
  const bad=rig([status('off',{deviceType:'Bot'})]);
  assert.equal(bad.get().error,'switchbot_unexpected_device');assert.equal(bad.calls.length,1);
  const absent=rig([status(undefined)]);
  assert.equal(absent.get().error,'switchbot_power_unknown');assert.equal(absent.calls.length,1);
});
test('オン要求はGET→POST→GET。毎回署名し、転送を禁止する',()=>{
  const r=rig([status('OFF'),{statusCode:100,body:{}},status('on')]);
  assert.deepEqual(r.get(),{ok:true,state:'on',commandSent:true});
  assert.equal(r.locked(),false);
  assert.deepEqual(r.calls.map(c=>c.opts.method),['get','post','get']);
  assert.deepEqual(r.calls.map(c=>c.url.split('/').at(-1)),['status','commands','status']);
  assert.deepEqual(JSON.parse(r.calls[1].opts.payload),{command:'turnOn',parameter:'default',commandType:'command'});
  const nonces=new Set();
  for(const c of r.calls) {
    const {Authorization,t,nonce,sign}=c.opts.headers;
    assert.equal(c.opts.followRedirects,false); assert.equal(Authorization,'dummy-auth');assert.equal(t,String(stamp));nonces.add(nonce);
    assert.equal(sign,createHmac('sha256','dummy-secret').update(Authorization+t+nonce).digest('base64'));
  }
  assert.equal(nonces.size,3);
  assert.equal(r.get('off').error,'plug_cooldown');assert.equal(r.calls.length,3);
});
test('POSTのオフ操作とGET互換の拒否を分離。Remo POSTは従来の入口を維持',()=>{
  const r=rig([status('on'),{statusCode:100},status('off')],{props:{SWITCHBOT_PLUG_DISABLE_GET:'true'}});
  assert.equal(r.get('off').error,'plug_get_disabled');
  const p={action:'plug',state:'off',k:plugKey};
  assert.equal(r.post(p,'application/json').error,'invalid_request');
  assert.equal(r.post({...p,k:mainKey}).error,'unauthorized');
  assert.equal(r.post(p,'text/plain','state=on').error,'invalid_request');
  assert.deepEqual(r.post({action:'remo'}),{previous:true});
  assert.deepEqual(r.post(p),{ok:true,state:'off',commandSent:true});
  assert.equal(JSON.parse(r.calls[1].opts.payload).command,'turnOff');
});
test('同じ状態と並行操作では送信しない。60秒後に新規の確認が可能',()=>{
  const r=rig([status('on'),status('off'),{statusCode:100},status('on')]);
  assert.deepEqual(r.get(),{ok:true,state:'on',commandSent:false});
  r.props.set('P6_PLUG_LAST_COMMAND_AT',String(stamp));
  assert.equal(r.get().error,'plug_cooldown');
  r.advance(60000);assert.equal(r.get().ok,true);
  const busy=rig([],{busy:true});assert.equal(busy.get().error,'plug_busy');assert.equal(busy.calls.length,0);
});
test('タイムアウト・未反映は確認保留。自動でコマンドを再送しない',()=>{
  let r=rig([status('off'),new Error('secret or body'),status('off')]);
  assert.deepEqual(r.get(),{ok:false,error:'switchbot_no_valid_response',outcome:'unconfirmed',state:'off'});
  assert.equal(r.get().error,'plug_cooldown');assert.equal(r.calls.filter(x=>x.opts.method==='post').length,1);
  r=rig([status('off'),{statusCode:100},status('off')]);
  assert.deepEqual(r.get(),{ok:false,error:'plug_state_unconfirmed',outcome:'unconfirmed',state:'off'});
  r=rig([{http:429,json:{message:'sensitive'}}]);assert.deepEqual(r.get(),{ok:false,error:'switchbot_rate_limited'});
  r=rig([status('off'),{statusCode:161,message:'sensitive'},status('off')]);
  assert.deepEqual(r.get(),{ok:false,error:'switchbot_device_offline',outcome:'unconfirmed',state:'off'});
});
