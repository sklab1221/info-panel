// 市の収集日と非公開の排出枠を重ねる。処理時刻はすべて日本時間。
const TRASH = Object.freeze({
  ttl:3600, categories:['燃やせるごみ','燃やせないごみ','ビン','カン','ペットボトル','古紙','古布','有害','容器包装プラスチック','シュレッダー紙'],
  city:['日付','品目'], overrides:['日付','開始','終了','品目','メモ'],
  config:['キー','値'], audit:['日付','種類','品目','文言'],
  source:'https://www.city.chofu.lg.jp/documents/16365/r8calendar_no4.txt'
});
function trashDate_(v) {
  const d=Date.parse(v+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==v)
    throw Error('trash_invalid_date');
  return v;
}
function trashShift_(date,n) {
  return jstDay_(jstMidnight_(trashDate_(date)),n);
}
function trashWeekday_(d) {
  return new Date(jstMidnight_(d)+SETTINGS.offset).getUTCDay();
}
function trashItems_(value) {
  const normalized=String(value).replace(/古紙・古布/g,'古紙、古布').trim();
  if(!normalized||normalized==='収集なし')return [];
  const values=normalized.split(/[\s、,，]+/);
  if(values.some(item=>!TRASH.categories.includes(item)))throw Error('trash_unknown_category');
  return [...new Set(values)];
}
function trashMinutes_(value) {
  if(typeof value!=='string'||!(/^(?:[01]\d|2[0-3]):[0-5]\d$/).test(value))throw Error('trash_invalid_time');
  const [h,m]=value.split(':').map(Number);
  return h*60+m;
}
function trashRules_(raw) {
  const config=JSON.parse(raw);
  if(!Array.isArray(config)||!config.length||config.length>28)throw Error('trash_invalid_config');
  return config.map(r=>{
    if(!r||!Number.isInteger(r.weekday)||r.weekday<0||r.weekday>6||!Array.isArray(r.items)||
      (r.whenCollected!==undefined&&!Array.isArray(r.whenCollected)))throw Error('trash_invalid_config');
    const start=trashMinutes_(r.start),end=trashMinutes_(r.end),items=trashItems_(r.items.join('、'));
    const whenCollected=trashItems_((r.whenCollected||[]).join('、'));
    if(start===end||!items.length||whenCollected.some(v=>!items.includes(v)))throw Error('trash_invalid_config');
    return {weekday:r.weekday,start,end,items,whenCollected};
  });
}
function trashOverrideRows_(rows) {
  return rows.map(([date,a,b,raw,memo])=>{
    const d=trashDate_(date);
    const items=trashItems_(raw);
    if(!a&&!b){
      if(items.length)throw Error('trash_invalid_override');
      return {date:d,cancel:true,memo};
    }
    const start=trashMinutes_(a),end=trashMinutes_(b);
    if(start===end)throw Error('trash_invalid_override');
    return {date:d,start,end,items,memo};
  });
}
function trashWindow_(date,r) {
  const endDate=trashShift_(date,r.end<r.start?1:0);
  return {date,collectionDate:endDate,start:jstMidnight_(date)+r.start*60000,end:jstMidnight_(endDate)+r.end*60000};
}
function trashNotices_(type,date,items,memo) {
  const labels={
    no_collection:'市の収集なし', no_window:'市は収集（'+date+'：'+items.join('・')+'）。マンションの排出時間帯がありません。管理会社の案内を確認',
    not_allowed:'市は収集するが、マンションの時間帯では出せない', missing:'市のデータ未設定',
    override:memo||'管理会社などによる臨時の排出ルール'
  };
  return {type,date,items,message:labels[type],detailOnly:type==='not_allowed'};
}
function trashCompute_(city,rules,overrides,from,to) {
  const windows=[],notices=[],byCollection=new Map(),overrideByDate=new Map();
  for(const o of overrides){
    if(!overrideByDate.has(o.date))overrideByDate.set(o.date,[]);
    overrideByDate.get(o.date).push(o);
  }
  for(let date=trashShift_(from,-1);date<=to;date=trashShift_(date,1)){
    const replacement=overrideByDate.get(date);
    if(replacement) {
      if(replacement.some(o=>o.cancel)&&replacement.length>1)throw Error('trash_conflicting_override');
      for(const o of replacement){
        notices.push(trashNotices_('override',date,o.items||[],o.memo));
        if(!o.cancel) windows.push({...trashWindow_(date,o),items:o.items,status:o.items.length?'available':'override',memo:o.memo});
      }
      continue;
    }
    for(const r of rules.filter(r=>r.weekday===trashWeekday_(date))){
      const w=trashWindow_(date,r), collected=city[w.collectionDate];
      // 隔週枠などは、市の実際の収集品目がある週だけ適用する。
      if(r.whenCollected.length&&(!collected||!collected.some(v=>r.whenCollected.includes(v))))continue;
      const items=collected?collected.filter(v=>r.items.includes(v)):[];
      const status=!collected?'missing':!collected.length?'no_collection':items.length?'available':'not_allowed';
      windows.push({...w,items,status});
      if(!byCollection.has(w.collectionDate))byCollection.set(w.collectionDate,[]);
      byCollection.get(w.collectionDate).push(r.items);
      if(status==='missing'||status==='no_collection')notices.push(trashNotices_(status,w.collectionDate,[]));
    }
  }
  for(let date=from;date<=to;date=trashShift_(date,1)){
    const collected=city[date];
    if(!collected||!collected.length)continue;
    const allowed=byCollection.get(date);
    // 実際の排出枠を上書きした日に通常計算の注意を重ねない。
    const replaced=rules.some(r=>[date,trashShift_(date,-1)].some(d=>overrideByDate.has(d)&&r.weekday===trashWeekday_(d)
      &&trashWindow_(d,r).collectionDate===date))
      || (overrideByDate.get(date)||[]).some(r=>r.cancel||trashWindow_(date,r).collectionDate===date)
      || (overrideByDate.get(trashShift_(date,-1))||[]).some(r=>!r.cancel&&trashWindow_(r.date,r).collectionDate===date);
    if(replaced)continue;
    if(!allowed)notices.push(trashNotices_('no_window',date,collected));
    else {
      const blocked=collected.filter(i=>!allowed.some(items=>items.includes(i)));
      if(blocked.length)notices.push(trashNotices_('not_allowed',date,blocked));
    }
  }
  const unique=new Map(notices.map(n=>[JSON.stringify(n),n]));
  return {windows:windows.sort((a,b)=>a.start-b.start||a.end-b.end),notices:[...unique.values()].sort((a,b)=>a.date.localeCompare(b.date))};
}
function trashView_(input,now) {
  const today=jstDay_(now),last=trashShift_(today,13);
  const {windows,notices}=trashCompute_(input.city,input.rules,input.overrides,today,last);
  const represent=w=>({start:new Date(w.start).toISOString(),end:new Date(w.end).toISOString(),collectionDate:w.collectionDate,
    items:w.items,status:w.status,message:w.status==='no_collection'?'市の収集なし':w.status==='missing'?'市のデータ未設定':w.memo||''});
  const active=windows.filter(w=>w.start<=now&&now<w.end);
  const available=active.filter(w=>w.items.length);
  const later=windows.filter(w=>w.start>now&&w.status!=='not_allowed'), upcoming=[];
  for(let d=today;d<=last;d=trashShift_(d,1)){
    upcoming.push({date:d,windows:windows.filter(w=>w.date===d||d===today&&w.date<today&&w.end>jstMidnight_(d)).map(represent),
      cityItems:input.city[d]||null, message:!input.city[d]?'市のデータ未設定':!input.city[d].length?'市の収集なし':''});
  }
  return {now:available.length?{
    items:[...new Set(available.flatMap(w=>w.items))],end:new Date(Math.min(...available.map(w=>w.end))).toISOString(),windows:available.map(represent)
  }:null,next:later.length?represent(later[0]):null,upcoming,
  notices:notices.filter(n=>n.date>=today&&n.date<=last),
  message:!input.city[today]?'市のデータ未設定':(active.find(w=>w.status==='no_collection')?'市の収集なし':'')};
}
