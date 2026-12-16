const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createContext,runInContext}=require('node:vm');
const source=readFileSync(join(__dirname,'../apps-script/Transit.gs'),'utf8');
const fixture='架空IDさん\n路線名：京王線\n21:38頃、新宿駅で発生した信号関係故障の影響で、\n列車に遅れが出ています。\n（12月13日22時09分現在）\n京王線の最新情報確認はこちら。\nhttps://transit.yahoo.co.jp/traininfo/detail/102/0/\n----------\n広告は保存しない';
const now=Date.parse('2026-12-13T22:10:00+09:00');
function setup(){
  const c=createContext({
    jstDay_:t=>new Date(t+9*3600000).toISOString().slice(0,10),
    jstMidnight_:d=>Date.parse(d+'T00:00:00+09:00'),
    trashRows_:sheet=>sheet||[],trashSheet_:()=>null,
    SpreadsheetApp:{openById:()=>({})},TRASH:{config:['キー','値']}
  });
  runInContext(source,c);
  return c;
}
function routes(){return [{name:'京王線',aliases:[]}];}
test('メールの事象・現在時刻・URLを抽出し、本文先頭のIDと広告を除く',()=>{
  const x=setup(), m=x.railMail_('Yahoo <alerts-transit@mail.yahoo.co.jp>',fixture,now,now,routes());
  assert.equal(m.summary,'21:38頃、新宿駅で発生した信号関係故障の影響で、 列車に遅れが出ています。');
  assert.equal(m.url,'https://transit.yahoo.co.jp/traininfo/detail/102/0/');
  assert.equal(m.asOf,Date.parse('2026-12-13T22:09:00+09:00'));
  assert.equal(x.railOccurred_(m.summary,m.asOf,now),Date.parse('2026-12-13T21:38:00+09:00'));
  assert.equal(x.railMail_('alerts-transit@mail.yahoo.co.jp@example.test',fixture,now,now,routes()),null);
  const y=Date.parse('2027-01-01T00:20:00+09:00');
  const past=x.railMail_('alerts-transit@mail.yahoo.co.jp',fixture.replace('12月13日22時09分','12月31日23時59分'),y,y,routes());
  assert.equal(past.asOf,Date.parse('2026-12-31T23:59:00+09:00'));
});
test('同じメールの二重処理防止',()=>{
  const x=setup();
  const msg={getId:()=> 'abc',getDate:()=>new Date(now),getFrom:()=> 'alerts-transit@mail.yahoo.co.jp',getPlainBody:()=>fixture};
  x.GmailApp={getUserLabelByName:()=>({getThreads:()=>[{getLastMessageDate:()=>new Date(now)},{getLastMessageDate:()=>new Date(now)}]}),getMessagesForThreads:()=>[[msg],[msg]]};
  const first=x.railPoll_({label:'ダミー',routes:routes()},new Map(),now);
  assert.equal(first.queue.length,1);assert.equal(first.added.size,1);
  assert.equal(x.railPoll_({label:'ダミー',routes:routes()},first.added,now).queue.length,0);
});
test('異常が続き、不明を挟んだ平常は連続扱いせず、平常2回で復旧',()=>{
  const x=setup(), l=x.railRoute_('京王線');
  x.railAlert_(l,{name:'京王線',summary:'遅延',asOf:now,received:now,url:''});
  x.railCheck_(l,{status:'abnormal',summary:'引き続き遅延'},now+1);
  assert.equal(l.status,'abnormal');
  for(const [i,status] of ['normal','unknown','normal'].entries())x.railCheck_(l,{status},now+i+2);
  assert.equal(l.status,'abnormal');
  x.railCheck_(l,{status:'normal'},now+5);
  assert.equal(l.status,'normal');assert.equal(l.monitoring,false);
});
test('ページの路線見出しと情報ブロックを確認。別路線や投稿を根拠に復旧しない',()=>{
  const x=setup(), prefix='<h1>京王線</h1><time>12月13日 22時09分<!-- -->更新</time><button>路線を登録</button>';
  const block=(title,body)=>'<div id="mdServiceStatus"><dl><dt><span></span>'+title+'</dt><dd><p>'+body+'</p></dd></dl></div>';
  const body=block('平常運転','現在､事故･遅延に関する情報はありません。');
  assert.equal(x.railPage_(prefix+body,['京王線']).status,'normal');
  assert.equal(x.railPage_(prefix+body,['副都心線']).status,'unknown');
  assert.equal(x.railPage_(prefix+'<h2>つぶやき</h2><span>平常運転</span><p>現在､事故･遅延に関する情報はありません。</p>',['京王線']).status,'unknown');
  assert.equal(x.railPage_(prefix+block('遅延','車両点検により、一部の列車に遅れが出ています。'),['京王線']).status,'abnormal');
});
test('旧URLから確認済み同一路線へのリダイレクトだけを許す。403・429では停止を要求',()=>{
  const x=setup(), calls=[];
  const responses=[{getResponseCode:()=>302,getHeaders:()=>({Location:'/diainfo/102/0'})},{getResponseCode:()=>429}];
  x.UrlFetchApp={fetch:(url,opt)=>{calls.push(url);assert.equal(opt.followRedirects,false);return responses.shift();}};
  const route=routes()[0], url='https://transit.yahoo.co.jp/traininfo/detail/102/0/';
  assert.equal(x.railFetch_({url},route).pause,true);assert.equal(calls.length,2);
  assert.equal(x.railFetch_({url:url+'?other=1'},route).status,'unknown');assert.equal(calls.length,2);
  responses.push({getResponseCode:()=>302,getHeaders:()=>({Location:'https://example.test/diainfo/102/0'})});
  assert.equal(x.railFetch_({url},route).status,'unknown');assert.equal(calls.length,3);
});
test('未設定とメール確認10分停止は全路線を確認できませんにする',()=>{
  const x=setup();
  const opts={P7_TRANSIT_MAIL_CHECKED_AT:String(now),SPREADSHEET_ID:'dummy'};
  const props={getProperty:key=>opts[key]||null};
  x.transitTick_(props,now); 
  assert.equal(x.transitResponse_(now,props).data.lines.every(l=>l.status==='unknown'),true);
  opts.P7_TRANSIT_ENABLED='true';
  assert.equal(x.transitResponse_(now+599999,props).data.lines.every(l=>l.status==='normal'),true);
  assert.equal(x.transitResponse_(now+600000,props).data.lines.every(l=>l.status==='unknown'),true);
});

test('現行URLは対象路線に限定。保存URLが空の過去の事象は同一路線のみ確認する',()=>{
  const x=setup(),target='https://transit.yahoo.co.jp/diainfo/102/0', route=routes()[0];
  const canon=fixture.replace('https://transit.yahoo.co.jp/traininfo/detail/102/0/',target);
  assert.equal(x.railMail_('alerts-transit@mail.yahoo.co.jp',canon,now,now,routes()).url,target);
  assert.equal(x.railMail_('alerts-transit@mail.yahoo.co.jp',canon.replace('/102/','/21/'),now,now,routes()).url,'');
  const calls=[];
  x.UrlFetchApp={fetch:url=>{calls.push(url);return {getResponseCode:()=>403};}};
  assert.equal(x.railFetch_({url:''},route).pause,true);
  assert.equal(x.railFetch_({url:target},route).pause,true);
  assert.equal(x.railFetch_({url:target.replace('/102/','/21/')},route).status,'unknown');
  assert.deepEqual(calls,[target,target]);
});
test('Yahoo公開ページにあるコメント入り更新時刻を認識し、コメントやスクリプト内の状態は無視',()=>{
  const x=setup(), title='<h1 class="title">山手線</h1><span class="subText">12月17日 2時32分<!-- -->更新</span>';
  const card='<div id="mdServiceStatus"><dl><dt><span class="icnNormalLarge"></span>平常運転</dt><dd class="normal"><p>現在､事故･遅延に関する情報はありません。</p></dd></dl></div>';
  for(const hidden of ['<!-- '+card+' -->','<script>'+card+'</script>'])assert.equal(x.railPage_(title+hidden,['山手線']).status,'unknown');
  assert.equal(x.railPage_(title+card,['山手線']).status,'normal');
});
