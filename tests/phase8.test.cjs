'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {readFileSync}=require('node:fs'),{join}=require('node:path');
const read=(name)=>readFileSync(join(__dirname,'../apps-script',name),'utf8');
const now=Date.parse('2030-01-03T06:30:00+09:00'),age=48*3600000,key='t'.repeat(40);
const src=read('Code.gs')+'\n'+read('AiNote.gs');
function rig(value,mode='postpartum'){
  let opens=0;
  const props={getProperty:k=>k==='API_SHARED_TOKEN'?key:k==='SPREADSHEET_ID'?'private-sheet':null};
  const c=vm.createContext({Date:class extends Date{static now(){return now;}},
    SpreadsheetApp:{openById:id=>{assert.equal(id,'private-sheet');opens++;return {getSheetByName:name=>{
      assert.equal(name,'ai_note');return value&&{getRange:r=>{assert.equal(r,'A1:B1');return {getValues:()=>[[value[0], value[1] instanceof Date?vm.runInContext('new Date('+value[1].getTime()+')',c):value[1]]]};}};
    }};}},
    CacheService:{getScriptCache:()=>({get:()=>null})},
    Utilities:{DigestAlgorithm:{SHA_256:'x'},base64EncodeWebSafe:()=>'',computeDigest:()=>[]},
    LockService:{getScriptLock:()=>({tryLock:()=>false})},
    PropertiesService:{getScriptProperties:()=>props},
    ContentService:{MimeType:{JSON:'x'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    babySections_:()=>({babyMode:mode}),transitResponse_:()=>({status:'ok'}),busResponse_:()=>({status:'ok'})});
  vm.runInContext(src,c);
  return {get:k=>c.doGet({parameters:{action:['state'],k:[k]}}),opens:()=>opens};
}
test('stateは新しい所見と48時間ちょうどの所見を返し、既存セクションを維持する',()=>{
  for(const at of [new Date(now-1000),new Date(now-age).toISOString()]){
    const r=rig(['  授乳間隔に変化があります。  ',at]);const s=r.get(key);
    assert.equal(s.babyMode,'postpartum');assert.equal(r.opens(),1);
    assert.deepEqual(s.sections.aiNote,{status:'ok',updatedAt:new Date(at).toISOString(),data:{text:'授乳間隔に変化があります。',updatedAt:new Date(at).toISOString()}});
    assert.equal(s.sections.bus.status,'ok');assert.equal(s.sections.transit.status,'ok');
  }
});
test('欠落・空欄・未来・48時間超・曖昧な日付・長文は非表示。認証前と妊娠中は読まない',()=>{
  for(const v of [null,['  ',new Date(now)],['仮',new Date(now-age-1)],['仮',new Date(now+1)],['仮','2030-01-03T06:30:00'],['仮','2029-02-30T10:00:00Z'],['🐣'.repeat(201),new Date(now)]]){
    assert.equal(rig(v).get(key).sections.aiNote,undefined);
  }
  const p=rig(['仮',new Date(now)],'pregnancy');
  assert.equal(p.get(key).sections.aiNote,undefined);assert.equal(p.opens(),0);
  const u=rig(['仮',new Date(now)]);assert.equal(u.get('wrong').error,'unauthorized');assert.equal(u.opens(),0);
});
test('所見UIはプレーンテキストだけで描画し、期限外を除く',()=>{
  const js=read('BabyView.html').match(/<script>([\s\S]*)<\/script>/)[1].replace('return {start,tick,mock,theme:','return {aiNoteView,start,tick,mock,theme:');
  const c=vm.createContext({document:{addEventListener(){},createElement(tag){return {tag,dataset:{},children:[],append(...children){this.children.push(...children);},set innerHTML(_){throw Error('HTML禁止');}};}},window:{addEventListener(){}}});
  vm.runInContext(js,c);
  const text='<img src=x onerror="alert(1)">', stamp=new Date(now-age).toISOString();
  const item=c.window.babyPanel.aiNoteView({sections:{aiNote:{data:{text,updatedAt:stamp}}}},now);
  assert.equal(item.children[1].textContent,text);assert.equal(item.children[0].textContent,'AIの所見');
  assert.equal(item.children.length,2);
  assert.equal(c.window.babyPanel.aiNoteView({sections:{aiNote:{data:{text,updatedAt:stamp}}}},now+1),null);
});

test('ダッシュボードのmockは産後のみ所見を生成し、妊娠時は引き継がない',()=>{
  const js=read('BabyView.html').match(/<script>([\s\S]*)<\/script>/)[1];
  const c=vm.createContext({document:{addEventListener(){}},window:{addEventListener(){}}});
  vm.runInContext(js,c);
  const base={generatedAt:'2030-02-01T14:30:00+09:00',sections:{aiNote:{data:{text:'旧データ'}}}};
  const baby=c.window.babyPanel;
  const s=baby.mock(base,'postpartum');
  assert.equal(s.sections.aiNote.data.text,'ここ3日は、夜の授乳の間隔がやや短めです。');
  assert.equal(s.sections.aiNote.data.updatedAt,base.generatedAt);
  assert.equal(baby.mock(base,'pregnancy').sections.aiNote,undefined);
  assert.equal(base.sections.aiNote.data.text,'旧データ');
});

test('旧所見の定型文だけを除き、本文とその他の文は保持する',()=>{
  const timestamp=new Date(now).toISOString();
  assert.equal(rig(['記録の傾向であり、診断ではありません。',timestamp]).get(key).sections.aiNote,undefined);
  assert.equal(rig(['夜の間隔が短めです（記録の傾向であり、診断ではありません）。\n体重は増加傾向です。',timestamp]).get(key).sections.aiNote.data.text,'夜の間隔が短めです。\n体重は増加傾向です。');
  assert.equal(rig(['夜の間隔が短めです。\n記録の傾向であり、診断ではありません。',timestamp]).get(key).sections.aiNote.data.text,'夜の間隔が短めです。');
});
