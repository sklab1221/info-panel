'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../apps-script/Bus.gs'),'utf8');
const d=86400000,jstMidnight_=day=>Date.parse(day+'T00:00:00+09:00'),jstDay_=(now,n=0)=>new Date(now+n*d+9*3600000).toISOString().slice(0,10);
const ctx={jstMidnight_,jstDay_};vm.createContext(ctx);vm.runInContext(src,ctx);
function gather(day,time,rows=[],overrides={},hol=()=>false){
  return ctx.busCompute_(Date.parse(day+'T'+time+'+09:00'),ctx.busBuild_(rows,overrides,{}),hol);
}
test('全4系統の固定時刻、翌日始発、運行会社色',()=>{
  const r=gather('2026-12-14','14:30:00').routes;
  assert.equal(JSON.stringify(r.map(x=>x.next.map(y=>y.time))),JSON.stringify([['14:40','14:58','15:16'],['14:44','15:04','15:24'],['14:36','15:06','15:36'],['14:42','15:02','15:22']]));
  assert.equal(r[3].color,'#00377E');assert.equal(r[0].next[0].minutesUntil,10);
});
test('深夜便を前日として扱い、最終便後は翌日始発を返す',()=>{
  const rows=[['鷹66','keio','weekday','25:10','三鷹駅南口','',''],['鷹66','keio','weekday','05:30','三鷹駅南口','','']];
  const r=gather('2026-12-15','00:05:00',rows).routes[3];
  assert.equal(r.next[0].time,'01:10');assert.equal(r.next[0].minutesUntil,65);
  const x=gather('2026-12-15','23:50:00',[rows[1]]).routes[3];
  assert.equal(x.ended,true);assert.equal(x.firstTomorrow.time,'05:30');
});
test('祝日カレンダーと上書き、祝日未確認',()=>{
  assert.equal(gather('2026-12-14','14:30:00',[],{},()=>true).dayType,'holiday');
  assert.equal(gather('2026-12-14','14:30:00',[],{'2026-12-14':'saturday'},()=>true).dayType,'saturday');
  assert.equal(gather('2026-12-14','14:30:00',[],{},()=>null).holidayUnverified,true);
});
