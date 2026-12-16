// 静的時刻表のみ。リアルタイムデータは取得しない。
const BUS={types:['weekday','saturday','holiday'], fields:['route','operator','day_type','depart_time','destination','via','note'],
  routes:{'吉05':['odakyu',12,880,18],'吉06':['odakyu',12,884,20],'吉14':['odakyu',11,876,30],'鷹66':['keio',11,882,20]},
  operators:{odakyu:['小田急バス','#C8361B'],keio:['京王バス','#00377E']}};
function busClock_(m){return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');}
function busMinutes_(s){const a=/^(\d{2}):([0-5]\d)$/.exec(s);return a&&Number(a[1])<48?Number(a[1])*60+Number(a[2]):null;}
function busDayType_(day,overrides,holiday){
  if(overrides[day])return overrides[day];
  const w=new Date(day+'T00:00:00Z').getUTCDay();
  return w===0||holiday?'holiday':w===6?'saturday':'weekday';
}
function busDummy_(route,type){
  const [,,anchor,step]=BUS.routes[route];
  const shift=BUS.types.indexOf(type)*2, items=[];
  for(let m=330+((anchor+shift-330)%step);m<=1470;m+=step)
    items.push({minutes:m,time:busClock_(m),destination:route==='鷹66'?'みどり駅 (ダミー)':'さくら駅 (ダミー)',via:'',note:''});
  return items;
}
function busBuild_(rows,overrides,colors){
  const map={};
  for(const [route,op,day,time,dest,via,note] of rows){
    if(!Object.hasOwnProperty.call(BUS.routes,route))continue;
    const minutes=busMinutes_(time);
    if(minutes===null||BUS.routes[route][0]!==op||!BUS.types.includes(day)||!dest)throw Error('invalid_bus_timetable');
    const key=route+'|'+day;
    (map[key]||(map[key]=[])).push({minutes,time,destination:dest,via,note});
  }
  for(const key of Object.keys(map)){
    const real=map[key].filter(x=>!x.destination.includes('(ダミー)'));
    if(real.length&&real.length!==map[key].length)throw Error('mixed_bus_timetable');
    map[key].sort((a,b)=>a.minutes-b.minutes);
  }
  return {map,overrides,colors,at:Date.now()};
}
function busData_(props) {
  const cache=CacheService.getScriptCache(), id=props.getProperty('SPREADSHEET_ID');
  const key='bus:v1:'+(id||'none');
  let raw;
  try{raw=cache.get(key);if(raw)return JSON.parse(raw);}catch(_){}
  if(!id)return busBuild_([],{}, {});
  const book=SpreadsheetApp.openById(id);
  const rows=(name,headers)=>trashRows_(trashSheet_(book,name,headers,false),headers);
  const overrides={};
  for(const [d,v] of rows('bus_overrides',['date','day_type'])){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!BUS.types.includes(v)||overrides[d])throw Error('invalid_bus_override');
    overrides[d]=v;
  }
  const colors={};
  for(const [k,v] of rows('config',TRASH.config))
    if(/^operator_color\.(?:odakyu|keio)$/.test(k)&&/^#[\da-f]{6}$/i.test(v))colors[k.split('.')[1]]=v;
  const data=busBuild_(rows('bus_timetable',BUS.fields),overrides,colors);
  try{cache.put(key,JSON.stringify(data),3600);}catch(_){}
  return data;
}
function busHoliday_(day){
  const cache=CacheService.getScriptCache(),key='bus:holiday:'+day, hit=cache.get(key);
  if(hit!==null)return hit==='1';
  const cal=CalendarApp.getCalendarById('ja.japanese#holiday@group.v.calendar.google.com');
  if(!cal)return null; // TODO(要確認): 環境の祝日カレンダー権限
  const a=jstMidnight_(day);
  const yes=cal.getEvents(new Date(a),new Date(a+86400000)).length>0;
  cache.put(key,yes?'1':'0',3600);return yes;
}
function busSchedule_(data,route,type){return data.map[route+'|'+type]||busDummy_(route,type);}
function busInfo_(route,rows){
  const [operator,stop]=BUS.routes[route];
  const dummy=rows.every(x=>x.destination.includes('(ダミー)'));
  return {route,operator,stop,operatorLabel:BUS.operators[operator][0],dummy,
    source:dummy?'ダミー時刻表（実際の発車時刻ではありません）':operator==='keio'?'京王バス・公共交通オープンデータセンター（公共交通オープンデータ基本ライセンス）':'小田急バス（登録した静的時刻表）'};
}
function busCompute_(now,data,holidayLookup){
  const days=[-1,0,1].map(n=>jstDay_(now,n)), types=[], unavailable=[];
  for(const day of days){
    let h=false;
    if(!data.overrides[day]&&new Date(day+'T00:00:00Z').getUTCDay()!==0)
      try{h=holidayLookup(day);}catch(_){h=null;}
    if(h===null)unavailable.push(day);
    types.push(busDayType_(day,data.overrides,h));
  }
  const routes=Object.keys(BUS.routes).map(route=>{
    const tables=types.map(type=>busSchedule_(data,route,type));
    const to=(row,i)=>{
      const at=jstMidnight_(days[i])+row.minutes*60000;
      return {...row,time:busClock_(row.minutes%1440),minutesUntil:Math.ceil((at-now)/60000),at};
    };
    const next=[...tables[0].filter(r=>r.minutes>=1440).map(r=>to(r,0)),...tables[1].map(r=>to(r,1))]
      .filter(r=>r.at>=now).sort((a,b)=>a.at-b.at).slice(0,3);
    const info=busInfo_(route,tables[1]);
    // 混在する過去日・翌日のダミー便も、各便の行き先にダミーと表示。
    return {...info,color:data.colors[info.operator]||BUS.operators[info.operator][1],
      destination:(next[0]||tables[1][0]||{}).destination||'',next,ended:!next.length,firstTomorrow:tables[2][0]?to(tables[2][0],2):null};
  });
  return {dayType:types[1],routes,sources:[...new Set(routes.map(r=>r.source))],holidayUnverified:unavailable.length>0,updatedAt:new Date(data.at).toISOString()};
}
function busResponse_(now,props){
  try{
    const data=busCompute_(now,busData_(props),busHoliday_);
    return {status:data.holidayUnverified?'stale':'ok',updatedAt:data.updatedAt,data};
  }catch(_){return {status:'error',updatedAt:null,data:null};}
}
function busFullResponse_(now,props,route,dayType){
  if(!Object.hasOwnProperty.call(BUS.routes,route)||(dayType&&!BUS.types.includes(dayType)))return {error:'invalid_bus_request'};
  try{
    const data=busData_(props), day=jstDay_(now);
    let holiday=false;
    if(!dayType&&!data.overrides[day])try{holiday=busHoliday_(day);}catch(_){holiday=null;}
    const type=dayType||busDayType_(day,data.overrides,holiday);
    const rows=busSchedule_(data,route,type);
    return {...busInfo_(route,rows),dayType:type,rows,holidayUnverified:holiday===null,updatedAt:new Date(data.at).toISOString()};
  }catch(_){return {error:'bus_unavailable'};}
}
