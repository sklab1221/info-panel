// 設定・蓄積は本人限定のシートでのみ扱う。
function babyConfig_(props) {
  const id=props.getProperty('SPREADSHEET_ID');
  if(!id)return {mode:'pregnancy',book:null,config:{}};
  const book=SpreadsheetApp.openById(id), rows=trashRows_(trashSheet_(book,'config',TRASH.config,false),TRASH.config);
  const wanted=['baby_mode','last_menstrual_period','due_date','birth_date','birth_weight_g','feed_expires_on','feeding_warn_minutes','diaper_warn_minutes'];
  const config={};
  for(const [k,v] of rows)if(wanted.includes(k)){
    if(babyOwn_(config,k))throw Error('baby_config_duplicate');
    config[k]=String(v).trim();
  }
  const mode=config.baby_mode||'pregnancy';
  if(!['pregnancy','postpartum'].includes(mode))throw Error('baby_config_mode');
  const threshold=(v,def)=>/^\d+$/.test(v||'')&&Number(v)>0&&Number(v)<=1440?Number(v):def;
  return {mode,book,config,
    birthDate:babyDate_(config.birth_date)!==null?config.birth_date:null,
    birthWeight:config.birth_weight_g?babyPositive_(Number(config.birth_weight_g)):null,
    feedingWarnMinutes:threshold(config.feeding_warn_minutes,180),diaperWarnMinutes:threshold(config.diaper_warn_minutes,240)};
}
function pregnancyView_(cfg,now) {
  const today=jstMidnight_(jstDay_(now)), c=cfg.config;
  const last=babyDate_(c.last_menstrual_period),due=babyDate_(c.due_date);
  if(last===null&&due===null)return null;
  const dueMs=due!==null?due:last+280*SETTINGS.day;
  const daysToDue=Math.round((dueMs-today)/SETTINGS.day);
  const elapsed=last!==null?Math.round((today-last)/SETTINGS.day):280-daysToDue;
  if(elapsed<0)return null;
  const gestationWeeks=Math.floor(elapsed/7),gestationDays=elapsed%7,overdue=daysToDue<0;
  const weekly=new Map();
  let sheet;
  try{sheet=cfg.book&&trashSheet_(cfg.book,'pregnancy_weekly',BABY.weekly,false);}catch(_){}
  for(const [week,growth,advice,source,approved] of trashRows_(sheet,BABY.weekly)){
    if(String(approved).toUpperCase()!=='TRUE'||(!growth&&!advice))continue;
    const key=week==='超過'?'超過':String(Number(week));
    weekly.set(key,{week:key,growth,advice,source});
  }
  const week=String(gestationWeeks);
  return {dueDate:jstDay_(dueMs),daysToDue,gestationWeeks,gestationDays,gestationMonth:Math.floor(gestationWeeks/4)+1,overdue,
    content:{current:weekly.get(overdue?'超過':week)||null,previous:weekly.get(String(gestationWeeks-1))||null,
      next:weekly.get(String(gestationWeeks+1))||null,message:'今週の内容は準備中です'}};
}
function babyArchive_(cfg) {
  const sheet=trashSheet_(cfg.book,'baby_records',BABY.records,false);
  if(!sheet)return {sheet,rows:[],coverage:[]};
  const out={sheet,rows:[],coverage:[]};
  const metric=s=>s===''?null:babyPositive_(Number(s));
  for(const [id,ts,type,value,unit,left,right,rank,from,to,span] of trashRows_(sheet,BABY.records)){
    if(id){
      const t=Date.parse(ts), period=Number(rank);
      if(!/^r_[A-Za-z0-9_-]{35,60}$/.test(id)||!Number.isFinite(t)||![1,28].includes(period)||!babyOwn_(BABY.kinds,type))throw Error('baby_archive_invalid');
      out.rows.push({id,ts:t,type,value:metric(value),unit:unit||null,left:metric(left),right:metric(right),rank:period});
    }
    if(from||to||span){
      const a=Date.parse(from),b=Date.parse(to),short=Number(span);
      if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||![1,28].includes(short))throw Error('baby_coverage_invalid');
      out.coverage.push([a,b,short]);
    }
  }
  return out;
}
function babyArchiveWrite_(cfg,value) {
  const target=trashSheet_(cfg.book,'baby_records',BABY.records,true);
  const lines=[];
  // 同じ setValues でレコードとカバレッジを更新。短期で消えたIDを長期で復活させない。
  for(let i=0;i<Math.max(value.rows.length,value.coverage.length);i++){
    const r=value.rows[i],s=value.coverage[i];
    lines.push([...(r?[r.id,babyIso_(r.ts),r.type,r.value===null?'':r.value,r.unit||'',r.left===null?'':r.left,r.right===null?'':r.right,r.rank]:Array(8).fill('')),
      ...(s?[babyIso_(s[0]),babyIso_(s[1]),s[2]]:['','',''])]);
  }
  trashWrite_(target,BABY.records,lines);
}
function babyDailyWrite_(cfg,value,now) {
  const existing=trashSheet_(cfg.book,'baby_daily',BABY.daily,true);
  const date=jstDay_(now),first=jstDay_(now,-28),last=value.coverage.reduce((n,r)=>Math.max(n,r[1]),0);
  const old=trashRows_(existing,BABY.daily).filter(r=>r[0]<first);
  const data=babyAggregate_(value,first,date,last>=now-BABY.stale?Math.min(now,last):now);
  const number=n=>n===null?'':n;
  trashWrite_(existing,BABY.daily,old.concat(data.map(d=>[
    d.date,number(d.milkMl),number(d.expressedMl),number(d.leftMinutes),number(d.rightMinutes),
    number(d.breastFeeds),number(d.formulaFeeds),number(d.expressedFeeds),number(d.pee),number(d.poop),
    number(d.longestFeedingMinutes),number(d.weightG),d.status
  ])));
}
