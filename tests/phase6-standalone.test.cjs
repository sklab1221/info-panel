const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {readFileSync}=require('node:fs'),{join}=require('node:path'),{createHmac}=require('node:crypto');
const src=readFileSync(join(__dirname,'../switchbot-standalone/Code.gs'),'utf8');
const id='001122AABBCC',key='k'.repeat(40);
function rig(script={},replies=[]){
  const props=new Map(Object.entries({SWITCHBOT_TOKEN:'mock-token',SWITCHBOT_SECRET:'mock-secret',SWITCHBOT_PLUG_DEVICE_ID:id,SWITCHBOT_PLUG_API_TOKEN:key,...script}));
  const calls=[], sleeps=[];let seq=0,time=1797380000000;
  const C=vm.createContext({
    Date:class extends Date{static now(){return time;}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)??null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    Utilities:{sleep:ms=>{sleeps.push(ms);time+=ms;},Charset:{UTF_8:'UTF-8'},getUuid:()=>String(++seq),base64Encode:b=>b.toString('base64'),computeHmacSha256Signature:(s,k)=>createHmac('sha256',k).update(s).digest()},
    UrlFetchApp:{fetch:(url,o)=>{
      calls.push([url,o]);const r=replies.shift();
      if(r&&r.latency)time+=r.latency;
      if(r instanceof Error)throw r;
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({statusCode:100,body:r})};
    }}
  });
  vm.runInContext(src,C);
  return {props,calls,sleeps,C,post:(p,q='',type='text/plain')=>C.doPost({queryString:q,postData:{type,contents:JSON.stringify(p)}})};
}
const status=power=>({deviceType:'Plug Mini (JP)',deviceId:id,power});
test('GET、無認証、クエリ、追加項目、大きな本文はプラグに到達しない',()=>{
  const r=rig();
  assert.equal(r.C.doGet({queryString:'action=plug'}).error,'post_required');
  assert.equal(r.post({action:'plug_status',k:'wrong'}).error,'unauthorized');
  assert.equal(r.post({action:'plug_status',k:key},'k=query').error,'invalid_request');
  assert.equal(r.post({action:'plug_status',k:key,id}).error,'invalid_request');
  assert.equal(r.post({action:'plug_status',k:'x'.repeat(512)}).error,'invalid_request');
  assert.equal(r.post({action:'plug',state:'on',k:key}).error,'plug_commands_disabled');
  assert.equal(r.calls.length,0);
});
test('既定の読み取り確認は可能、操作は対象プラグと状態を確認して1回だけ送信する',()=>{
  const a=rig({},[status('off')]);
  assert.deepEqual(a.post({action:'plug_status',k:key}),{ok:true,state:'off'});
  const b=rig({SWITCHBOT_PLUG_COMMANDS_ENABLED:'true'},[status('off'),{},status('on')]);
  assert.deepEqual(b.post({action:'plug',k:key,state:'on'}),{ok:true,state:'on',commandSent:true});
  assert.deepEqual(b.calls.map(c=>c[1].method),['get','post','get']);
  assert.equal(b.calls[1][1].followRedirects,false);
  assert.equal(b.post({action:'plug',k:key,state:'off'}).error,'plug_cooldown');
  const c=rig({SWITCHBOT_PLUG_COMMANDS_ENABLED:'true'},[status('on'),new Error('通信失敗'),status('on')]);
  assert.equal(c.post({action:'plug',k:key,state:'off'}).outcome,'unconfirmed');
  assert.equal(c.calls.filter(x=>x[1].method==='post').length,1);
});
test('エディタでプラグ型と完全一致名を1件だけ登録し、電源操作・再紐付けをしない',()=>{
  const r=rig({SWITCHBOT_PLUG_DEVICE_ID:null,SWITCHBOT_PLUG_DEVICE_NAME:'充電テスト'},[{deviceList:[{deviceType:'Plug Mini (JP)',deviceId:id,deviceName:'充電テスト'}]}]);
  assert.match(r.C.bindPlugByExactName(),/1件/);
  assert.equal(r.props.get('SWITCHBOT_PLUG_DEVICE_ID'),id);
  assert.equal(r.calls[0][0],'https://api.switch-bot.com/v1.1/devices');
  assert.throws(()=>r.C.bindPlugByExactName(),/device_already_bound/);
  assert.equal(r.calls.length,1);
});

test('ONとOFFの両方向で、受付直後の旧状態から追跡し、命令は1回だけ',()=>{
  for(const [wanted,before] of [['off','on'],['on','off']]){
    const r=rig({SWITCHBOT_PLUG_COMMANDS_ENABLED:'true'},
      [status(before),{},status(before),status(before),status(wanted)]);
    assert.deepEqual(r.post({action:'plug',k:key,state:wanted}),{ok:true,state:wanted,commandSent:true});
    assert.deepEqual(r.sleeps,[1500,2000]);
    assert.deepEqual(r.calls.map(x=>x[1].method),['get','post','get','get','get']);
  }
});
test('永続不一致と読取不能では保留。通信遅延でも追加命令を出さない',()=>{
  const inbound={SWITCHBOT_PLUG_COMMANDS_ENABLED:'true'};
  let r=rig(inbound,[status('on'),{},...Array(4).fill(status('on'))]);
  assert.deepEqual(r.post({action:'plug',k:key,state:'off'}),{ok:false,error:'plug_state_unconfirmed',outcome:'unconfirmed',state:'on'});
  assert.deepEqual(r.sleeps,[1500,2000,2000]);
  assert.equal(r.calls.filter(x=>x[1].method==='post').length,1);
  r=rig(inbound,[status('off'),{},{...status('off'),latency:6000}]);
  assert.equal(r.post({action:'plug',k:key,state:'on'}).outcome,'unconfirmed');
  assert.equal(r.calls.length,3);
  r=rig(inbound,[status('off'),{},...Array(4).fill(new Error('読み取り不能'))]);
  const result=r.post({action:'plug',k:key,state:'on'});
  assert.equal(result.error,'plug_state_unconfirmed');assert.equal(result.state,null);
  assert.equal(r.calls.filter(x=>x[1].method==='post').length,1);
});
