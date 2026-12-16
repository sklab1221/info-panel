'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm'),{readFileSync}=require('node:fs'),{join}=require('node:path');
const source=readFileSync(join(__dirname,'../apps-script/Code.gs'),'utf8');
test('バスの詳細取得はHTTPと画面RPCの両方で認証・入力検証後のみ実行する',()=>{
  const key='X'.repeat(40), hits=[];
  const props={getProperty:k=>k==='API_SHARED_TOKEN'?key:null};
  const ctx={PropertiesService:{getScriptProperties:()=>props},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    busFullResponse_:(_now,_props,route,dayType)=>{hits.push([route,dayType]);return {route,dayType,rows:[]};}};
  runInNewContext(source,ctx);
  const get=p=>ctx.doGet({parameters:{action:['bus_full'],...p}});
  assert.equal(get({route:['吉05']}).error,'unauthorized');
  assert.equal(get({route:['吉05'],k:[key,key]}).error,'unauthorized');
  assert.equal(get({route:['吉05','吉06'],k:[key]}).error,'invalid_request');
  assert.equal(get({route:['吉05'],k:[key],dayType:['holiday','weekday']}).error,'invalid_request');
  assert.equal(get({route:['../../'],k:[key]}).error,'invalid_request');
  assert.equal(ctx.apiBusFull('wrong','鷹66','holiday').error,'unauthorized');
  assert.equal(ctx.apiBusFull(key,'鷹66','wrong').error,'invalid_request');
  assert.equal(hits.length,0);
  assert.equal(get({route:['吉05'],k:[key],dayType:['weekday']}).route,'吉05');
  assert.equal(ctx.apiBusFull(key,'鷹66','holiday').dayType,'holiday');
  assert.deepEqual(hits,[['吉05','weekday'],['鷹66','holiday']]);
});
test('既存tickで電車を先に処理し、失敗してもぴよログを止めない',()=>{
  const hits=[];
  const values=new Map();
  const props={getProperty:k=>values.get(k)||null,setProperty:(k,v)=>values.set(k,v)};
  const ctx={PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    transitTick_:()=>{hits.push('rail');throw Error('offline');},babyArchiveTick_:()=>hits.push('baby')};
  runInNewContext(source,ctx);ctx.tick();ctx.tick();assert.deepEqual(hits,['rail','baby']);
});
