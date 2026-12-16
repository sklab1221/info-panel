'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {readFileSync}=require('node:fs'),{join}=require('node:path');
const html=readFileSync(join(__dirname,'../apps-script/Dashboard.html'),'utf8');
const src=html.match(/<script id="dashboard-fit">([\s\S]*?)<\/script>/)[1];
test('横向きiframe内の4ページ相当を個別に収め、縦向きは縮小しない',()=>{
  const board={style:{},offsetHeight:922},dialog={style:{}};
  const events={},frames=[],viewport={matches:true};let observe,watch;
  const window={innerWidth:1348,innerHeight:889,requestAnimationFrame:fn=>frames.push(fn),
    matchMedia:()=>viewport,addEventListener:(k,v)=>{events[k]=v;}};
  vm.runInNewContext(src,{document:{querySelector:s=>s==='.wrap'?board:dialog},window,
    ResizeObserver:class{constructor(f){watch=f;}observe(e){observe=e;}}});
  const flush=()=>{assert.equal(frames.length,1);frames.shift()();};
  assert.equal(observe,board);
  flush();assert.equal(board.style.width,'1348px');
  for(const height of [922,995,971,961]){
    board.offsetHeight=height;watch();watch();flush();assert.ok(height*Number(board.style.zoom)<=889);
    assert.ok(Number(board.style.zoom)>0.85);
  }
  assert.deepEqual(dialog.style,{});
  viewport.matches=false;events.resize();flush();
  assert.equal(board.style.zoom,'');assert.equal(board.style.width,'');
});
test('詳細ダイアログを縮小用ラッパーの外に置く',()=>{
  assert.match(html,/<\/main>\s*<\/div>\s*<dialog id="details"/);
});
