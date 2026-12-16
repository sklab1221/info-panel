'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),{join}=require('node:path'),{createContext,runInContext}=require('node:vm'),{createHash}=require('node:crypto');
const code=['Code.gs','Providers.gs','Trash.gs','TrashSheets.gs','TrashImport.gs','Remo.gs','RemoControls.gs','SwitchBot.gs'].map(n=>readFileSync(join(__dirname,'../apps-script',n),'utf8')).join('\n');
function fixture(){
  const start=Date.parse('2031-02-01T12:00:00Z');
  const auth='k'.repeat(36),bearer='z'.repeat(24);
  const props=new Map([['API_SHARED_TOKEN',auth],['SPREADSHEET_ID','test-fixture'],['NATURE_REMO_TOKEN',bearer]]),cache=new Map();
  const rooms=[{id:'alpha',name:'部屋A',deviceId:'source-fixture-a',appliances:[
    {id:'ac',name:'空調',type:'ac',applianceId:'appliance-fixture-a'},
    {id:'lamp',name:'照明',type:'light',applianceId:'appliance-fixture-b',buttons:{power:{signalId:'signal-fixture-a'}}},
    {id:'screen',name:'テレビ',type:'tv',applianceId:'appliance-fixture-c',buttons:{power:{preset:'power_sample'},volumeUp:{preset:'vol_sample'}}}
  ]},{id:'beta',name:'部屋B',deviceId:'source-fixture-b',appliances:[]}];
  const gas={now:start,locked:true,roomSettings:JSON.stringify(rooms),events:true,http:200,httpGet:null,netFail:false,api:[],headers:{}};
  const ranges={cool:{temp:['20','21'],vol:[''],dir:[''],dirh:['']},warm:{temp:['22','24'],vol:['','1'],dir:[''],dirh:['']}};
  const fixtures={
    '/1/devices':[
      {id:'source-fixture-a',newest_events:{te:{val:24.1,created_at:new Date(start).toISOString()},hu:{val:53,created_at:new Date(start).toISOString()}}},
      {id:'source-fixture-b',newest_events:{te:{val:21.1,created_at:new Date(start).toISOString()}}}
    ],
    '/1/appliances':[
      {id:'appliance-fixture-a',device:{id:'source-fixture-a'},aircon:{tempUnit:'c',range:{modes:ranges}},settings:{mode:'warm',temp:'24',temp_unit:'c',button:'power-off',vol:'1',dir:'',dirh:''}},
      {id:'appliance-fixture-b',device:{id:'source-fixture-a'},signals:[{id:'signal-fixture-a'}]},
      {id:'appliance-fixture-c',device:{id:'source-fixture-a'},tv:{buttons:[{name:'vol_sample'},{name:'power_sample'}]}}
    ]};
  const p={getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)};
  const ctx=createContext({
    Date:class extends Date{static now(){return gas.now;}},
    PropertiesService:{getScriptProperties:()=>p},
    LockService:{getScriptLock:()=>({tryLock:()=>gas.locked,releaseLock:()=>{}})},
    CacheService:{getScriptCache:()=>({get:k=>cache.has(k)&&cache.get(k)[1]>gas.now?cache.get(k)[0]:null,put:(k,v,s)=>cache.set(k,[v,gas.now+s*1000])})},
    Utilities:{computeDigest:(_,v)=>createHash('sha256').update(v).digest(),DigestAlgorithm:{SHA_256:'sha256'},base64EncodeWebSafe:v=>v.toString('base64url'),newBlob:v=>({getBytes:()=>Buffer.from(v)})},
    ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>s})},
    HtmlService:{createTemplateFromFile:(s)=>({evaluate:()=>({file:s,setTitle(){return this;},addMetaTag(){return this;}})})},
    SpreadsheetApp:{openById:()=>({getSheetByName:n=>n==='config'?{getLastRow:()=>2,getRange:startRow=>({getDisplayValues:()=>startRow===1?[['キー','値']]:[['remo_rooms',gas.roomSettings]]})}:null})},
    UrlFetchApp:{fetch:(url,opts)=>{
      assert.equal(opts.headers.Authorization,'Bearer '+bearer);
      assert.equal(opts.followRedirects,false);
      const path=url.slice('https://api.nature.global'.length);
      gas.api.push([path,opts.method,opts.payload]);
      if(opts.method==='post'&&gas.netFail)throw Error(bearer);
      const code=opts.method==='get'&&gas.httpGet!==null?gas.httpGet:gas.http;
      const snapshot=path==='/1/devices'&&!gas.events?[]:fixtures[path]||{};
      return {getResponseCode:()=>code,getAllHeaders:()=>gas.headers,getContentText:()=>JSON.stringify(snapshot)};
    }}
  });
  runInContext(code,ctx);
  let n=0;
  const get=k=>JSON.parse(ctx.doGet({parameters:{action:['state'],k:[k===undefined?auth:k]}}));
  const raw=(b,ctype='text/plain; charset=utf-8')=>JSON.parse(ctx.doPost({postData:{type:ctype,contents:JSON.stringify(b)}}));
  const post=(appliance,command,rest)=>raw({k:auth,action:'remo',room:'alpha',appliance,command,requestId:'request-mock-'+(++n),...rest});
  return {ctx,p,props,cache,auth,bearer,gas,fixtures,get,raw,post,start};
}
test('認証済みstateの室温・湿度・時刻・家電メニューに実IDやBearerを含めない',()=>{
  const f=fixture();
  assert.deepEqual(f.get('bad'),{error:'unauthorized'});
  assert.equal(f.ctx.doGet({parameters:{action:['dashboard']}}).file,'Dashboard');
  assert.equal(f.gas.api.length,0);
  const r=f.get(),{room,remo}=r.sections;
  assert.equal(room.status,'ok');assert.equal(remo.status,'ok');
  assert.deepEqual(room.data.rooms.map(r=>r.temperature),[24.1,21.1]);
  assert.equal(room.data.rooms[0].humidity,53);
  assert.equal(room.data.rooms[0].updatedAt,new Date(f.start).toISOString());
  assert.ok(!Object.hasOwn(room.data.rooms[1],'humidity'));
  assert.ok(remo.data.rooms[0].appliances[0].buttons.some(b=>b.id==='temperature'&&b.value==='24'));
  assert.doesNotMatch(JSON.stringify(r),/source-fixture|appliance-fixture|signal-fixture|vol_sample/);
  assert.ok(!JSON.stringify(r).includes(f.bearer));
  assert.equal(f.gas.api.length,2);f.get();assert.equal(f.gas.api.length,2);
  f.gas.now+=60000;f.gas.http=503;
  const stale=f.get().sections;
  assert.equal(stale.room.status,'stale');assert.equal(stale.remo.status,'stale');
  assert.equal(stale.room.updatedAt,room.updatedAt);
  assert.equal(stale.room.data.rooms[0].temperature,24.1);
  assert.deepEqual(stale.remo, {...remo,status:'stale'});
  const requests=f.gas.api.length;f.get();assert.equal(f.gas.api.length,requests);
});
test('POSTは認証、許可済み部屋と家電、予約済みボタンだけを送る',()=>{
  const f=fixture();
  assert.deepEqual(f.raw({action:'remo'}),{error:'unauthorized'});
  assert.deepEqual(f.raw({},'application/json'),{error:'invalid_body'});
  assert.deepEqual(f.post('lamp','power',{room:'beta'}),{error:'not_allowed'});
  assert.deepEqual(f.post('lamp','power',{signalId:'fake-id'}),{error:'invalid_command'});
  assert.equal(f.gas.api.length,0);
  const s=f.post('lamp','power',{requestId:'dedup-fixture-01'});
  assert.equal(s.result,'sent');assert.equal(s.confirmed,false);
  assert.deepEqual(f.post('lamp','power',{requestId:'dedup-fixture-01'}),{error:'duplicate_request'});
  assert.equal(f.post('screen','volumeUp').result,'sent');
  assert.deepEqual(f.gas.api.filter(x=>x[1]==='post'),[
    ['/1/signals/signal-fixture-a/send','post',''],
    ['/1/appliances/appliance-fixture-c/tv','post','button=vol_sample']
  ]);
});
test('ACのオンオフ・モデル別運転と温度、範囲外拒否、選んだモードに合う既定値',()=>{
  const f=fixture();
  assert.deepEqual(f.post('ac','temperature',{value:'29'}),{error:'invalid_command'});
  for(const [cmd,value] of [['powerOff'],['powerOn'],['mode','cool'],['temperature','22']]){
    const r=f.post('ac',cmd,value?{value}:{});assert.equal(r.result,'sent');
  }
  const ir=f.gas.api.filter(x=>x[1]==='post');
  assert.equal(ir.length,4);
  const expected=[['power-off','warm','24','1'],['','warm','24','1'],['','cool','21',''],['','warm','22','1']];
  ir.forEach(([path,_,body],i)=>{
    assert.equal(path,'/1/appliances/appliance-fixture-a/aircon_settings');
    const q=new URLSearchParams(body);
    assert.deepEqual(['button','operation_mode','temperature','air_volume'].map(k=>q.get(k)),expected[i]);
    assert.equal(q.get('temperature_unit'),'c');
  });
});
test('旧値は欠けたセンサーだけを保持し、別機器のボタンは送らない',()=>{
  const f=fixture();f.get();
  f.gas.events=false;f.gas.now+=60000;
  f.fixtures['/1/appliances'][1].device.id='source-fixture-b';
  const {room,remo}=f.get().sections;
  assert.equal(room.status,'stale');assert.equal(room.data.rooms[0].temperature,24.1);
  assert.equal(remo.data.rooms[0].appliances[1].available,false);
  assert.deepEqual(f.post('lamp','power'),{error:'not_allowed'});
});
test('1分10回・5分30回上限、429リセット、タイムアウト時の自動再送なし',()=>{
  const f=fixture();
  for(let i=0;i<10;i++)f.ctx.remoBudget_(f.p,f.start);
  assert.throws(()=>f.ctx.remoBudget_(f.p,f.start),/rate_limited/);
  for(let m=1;m<3;m++)for(let i=0;i<10;i++)f.ctx.remoBudget_(f.p,f.start+m*60000);
  assert.throws(()=>f.ctx.remoBudget_(f.p,f.start+180000),/rate_limited/);
  assert.doesNotThrow(()=>f.ctx.remoBudget_(f.p,f.start+300000));
  const g=fixture();g.get();
  g.gas.http=429;g.gas.headers={'X-Rate-Limit-Reset':String((g.start+87000)/1000)};
  assert.deepEqual(g.post('lamp','power'),{error:'rate_limited',retryAfterSeconds:87});
  const n=g.gas.api.length;
  assert.deepEqual(g.post('lamp','power'),{error:'rate_limited',retryAfterSeconds:87});
  assert.equal(g.gas.api.length,n);
  g.gas.now+=88000;g.gas.http=200;g.gas.netFail=true;
  assert.deepEqual(g.post('lamp','power',{requestId:'unknown-fixture-01'}),{error:'delivery_unknown'});
  assert.deepEqual(g.post('lamp','power',{requestId:'unknown-fixture-01'}),{error:'duplicate_request'});
  assert.equal(g.gas.api.filter(x=>x[1]==='post').length,2);
});
