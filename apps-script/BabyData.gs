// ぴよログの公開仕様で定義された、画面に必要な項目だけを残す。
const BABY = Object.freeze({
  feed:['BreastFeeding','Formula','ExpressedBreastMilk'], diaper:['Pee','Poop'],
  kinds:{BreastFeeding:'breast',Formula:'formula',ExpressedBreastMilk:'expressed',Pumping:'pumping',Pee:'pee',Poop:'poop',Sleep:'sleep',WakeUp:'wake',Weight:'weight'},
  weekly:['週','赤ちゃんの成長','アドバイス','出典のメモ','確認済み'],
  records:['event_id','JST日時','type','数値','単位','左秒','右秒','取得幅','範囲開始','範囲終了','範囲幅'],
  daily:['日付','ミルクml','搾母乳ml','母乳左分','母乳右分','母乳回数','ミルク回数','搾母乳回数','おしっこ回数','うんち回数','授乳の最長間隔分','体重g','集計範囲'],
  stale:240000, alert:21600000, archive:900000
});
function babyOwn_(o,k){return Object.prototype.hasOwnProperty.call(o,k);}
function babyDate_(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return null;
  const ms=jstMidnight_(value);
  return Number.isFinite(ms)&&jstDay_(ms)===value?ms:null;
}
function babyIso_(ms){return new Date(ms+SETTINGS.offset).toISOString().replace('Z','+09:00');}
function babyUtc_(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v)&&babyDate_(v.slice(0,10))!==null?Date.parse(v):NaN;}
function babyPositive_(v){return typeof v==='number'&&Number.isFinite(v)&&v>0?v:null;}
function babyKey_(s){return 'r_'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s)).replace(/=+$/,'');}
function babyParse_(json,days,hash) {
  if(!json||json.schema_version!==1)throw Error('schema_unsupported');
  const a=babyUtc_(json.range&&json.range.from),b=babyUtc_(json.range&&json.range.to),stamp=babyUtc_(json.generated_at);
  if(!Number.isFinite(a)||b!==stamp||b-a!==days*SETTINGS.day||!Array.isArray(json.records)||json.records.length>25000)throw Error('feed_invalid');
  const rows=[], ids=new Set();
  let prior=a;
  for(const e of json.records){
    const ts=babyUtc_(e&&e.datetime),id=e&&e.event_id;
    if(!Number.isFinite(ts)||ts<a||ts>=b||ts<prior||typeof id!=='string'||!id||id.length>512||ids.has(id)||typeof e.type!=='string')
      throw Error('feed_invalid');
    prior=ts; ids.add(id);
    if(!babyOwn_(BABY.kinds,e.type))continue;
    const wanted=e.type==='Weight'?'kg':['BreastFeeding','Formula','ExpressedBreastMilk','Pumping'].includes(e.type)?'ml':null;
    const value=wanted&&e.value&&e.value.unit===wanted?babyPositive_(e.value.value):null;
    rows.push({id:hash(id),ts,type:e.type,value,unit:value!==null?wanted:null,
      left:e.type==='BreastFeeding'?babyPositive_(e.leftTime):null,right:e.type==='BreastFeeding'?babyPositive_(e.rightTime):null,rank:days});
  }
  return {from:a,to:b,rank:days,rows};
}
function babyUnion_(v) {
  const out=[];
  for(const [a,b] of v.slice().sort((p,q)=>p[0]-q[0])){
    if(out.length&&a<=out[out.length-1][1])out[out.length-1][1]=Math.max(b,out[out.length-1][1]);
    else out.push([a,b]);
  }
  return out;
}
function babyMerge_(archive,snap) {
  const hold=snap.rank===28?babyUnion_(archive.coverage.filter(p=>p[2]===1).map(p=>p.slice(0,2))):[];
  const inShort=t=>hold.some(([a,b])=>a<=t&&t<b);
  const within=t=>snap.from<=t&&t<snap.to;
  const replace=t=>within(t)&&!inShort(t);
  const rows=new Map();
  const existing=new Map(archive.rows.map(r=>[r.id,r]));
  // 体重は期間内で確認できない場合も保持する。再出現した同じIDは更新。
  for(const r of archive.rows)if(!replace(r.ts)||r.type==='Weight')rows.set(r.id,r);
  for(const r of snap.rows){
    const old=existing.get(r.id);
    if(!replace(r.ts)||(old&&inShort(old.ts)&&old.rank===1))continue;
    if(old&&old.type==='Weight'&&(r.type!=='Weight'||r.value===null))continue;
    rows.set(r.id,r);
  }
  const coverage=[1,28].flatMap(rank=>babyUnion_(archive.coverage.filter(p=>p[2]===rank).map(p=>p.slice(0,2))
    .concat(rank===snap.rank?[[snap.from,snap.to]]:[])).map(p=>[...p,rank]));
  return {rows:[...rows.values()].sort((x,y)=>x.ts-y.ts||x.id.localeCompare(y.id)),coverage};
}
function babyAggregate_(archive,from,to,upTo) {
  const coverage=babyUnion_(archive.coverage.map(p=>p.slice(0,2)));
  const represents=(date)=>{
    const a=jstMidnight_(date),b=date===to?Math.min(a+SETTINGS.day,upTo):a+SETTINGS.day;
    if(b<=a)return 'missing';
    return coverage.some(([x,y])=>x<=a&&y>=b)?'full':coverage.some(([x,y])=>x<b&&y>a)?'partial':'missing';
  };
  const result=new Map();
  for(let t=jstMidnight_(from);t<=jstMidnight_(to);t+=SETTINGS.day){
    const date=jstDay_(t), status=represents(date);
    result.set(date,{date,status,milkMl:0,expressedMl:0,leftMinutes:0,rightMinutes:0,breastFeeds:0,formulaFeeds:0,
      expressedFeeds:0,pee:0,poop:0,longestFeedingMinutes:null,weightG:null});
  }
  let last=null;
  const take=(d,key,v)=>{d[key]=d[key]===null||v===null?null:(d[key]+v);};
  for(const r of archive.rows){
    if(r.ts>=upTo)continue;
    const d=result.get(jstDay_(r.ts));
    if(BABY.feed.includes(r.type)){
      if(last!==null){
        const prev=result.get(jstDay_(last));
        if(prev&&coverage.some(([a,b])=>a<=last&&b>r.ts)){
          const duration=(r.ts-last)/60000;
          prev.longestFeedingMinutes=Math.max(prev.longestFeedingMinutes||0,duration);
        }
      }
      last=r.ts;
    }
    if(!d)continue;
    if(r.type==='Formula'){d.formulaFeeds++;take(d,'milkMl',r.value);}
    if(r.type==='ExpressedBreastMilk'){d.expressedFeeds++;take(d,'expressedMl',r.value);}
    if(r.type==='BreastFeeding'){d.breastFeeds++;take(d,'leftMinutes',r.left===null?null:r.left/60);take(d,'rightMinutes',r.right===null?null:r.right/60);}
    if(r.type==='Pee')d.pee++;
    if(r.type==='Poop')d.poop++;
    if(r.type==='Weight'&&r.value!==null)d.weightG=Math.round(r.value*1000);
  }
  return [...result.values()].map(d=>{
    if(d.status!=='full')for(const k of Object.keys(d))if(!['date','status','weightG'].includes(k))d[k]=null;
    return d;
  });
}
function babyWeights_(rows,cfg,now) {
  const separate=new Map();
  for(const r of rows)if(r.type==='Weight'&&r.value!==null&&r.ts<=now)separate.set(jstDay_(r.ts),{date:jstDay_(r.ts),kg:r.value,at:babyIso_(r.ts)});
  const origin=cfg.birthDate&&cfg.birthWeight!==null?{date:cfg.birthDate,kg:cfg.birthWeight/1000,birth:true}:null;
  if(origin&&!separate.has(origin.date)&&jstMidnight_(origin.date)<=now)separate.set(origin.date,origin);
  const values=[...separate.values()].sort((a,b)=>a.date.localeCompare(b.date)),n=values.length;
  const gain=(a,b)=>Math.round((a.kg-b.kg)*1000);
  const rate=(a,b)=>a.date>b.date?Math.round(gain(a,b)*SETTINGS.day/(jstMidnight_(a.date)-jstMidnight_(b.date))*10)/10:null;
  const weights=values.map((w,i)=>({...w,deltaG:i?gain(w,values[i-1]):null,gPerDay:i?rate(w,values[i-1]):null}));
  const last=weights[n-1],minimum=weights.reduce((a,b)=>!a||b.kg<a.kg?b:a,null);
  const weight=!last?null:{kg:last.kg,date:last.date,changeFromBirthG:origin&&last.date>=origin.date&&n>=2?gain(last,origin):null,
    fromBirthGPerDay:origin&&n>=2?rate(last,origin):null,fromMinimumGPerDay:n>=2?rate(last,minimum):null,
    fromPreviousGPerDay:n>=2?rate(last,weights[n-2]):null};
  return {weight,weights};
}
function babyView_(archive,cfg,now) {
  const cutoff=now-SETTINGS.day, week=now-7*SETTINGS.day;
  const eligible=archive.rows.filter(r=>r.ts<=now);
  const recent=eligible.filter(r=>r.ts>=cutoff);
  const latest=(k)=>{const r=eligible.slice().reverse().find(r=>k.includes(r.type));return r?babyIso_(r.ts):null;};
  const coverage=babyUnion_(archive.coverage.map(p=>p.slice(0,2)));
  const lastCoverage=coverage.length?coverage[coverage.length-1][1]:0;
  const coveredTo=Math.min(now,lastCoverage);
  const feeds=eligible.filter(r=>r.ts>=week&&BABY.feed.includes(r.type));
  const gaps=feeds.slice(1).map((r,i)=>coverage.some(([a,b])=>a<=feeds[i].ts&&b>r.ts)?r.ts-feeds[i].ts:null).filter(v=>v>0).sort((a,b)=>a-b);
  const mid=Math.floor(gaps.length/2), median=gaps.length?(gaps[mid]+gaps[Math.floor((gaps.length-1)/2)])/2:null;
  const timeline24h=recent.filter(r=>r.type!=='Weight').map(r=>{
    const event={time:babyIso_(r.ts),kind:BABY.kinds[r.type]};
    if(r.unit==='ml')event.amountMl=r.value;
    if(r.type==='BreastFeeding'&&(r.left!==null||r.right!==null))event.minutes=((r.left||0)+(r.right||0))/60;
    return event;
  });
  const milk=recent.filter(r=>r.type==='Formula');
  const fullyCovered=coverage.some(([a,b])=>a<=cutoff&&b>=coveredTo)&&coveredTo>=now-BABY.stale;
  const {weight,weights}=babyWeights_(eligible,cfg,now);
  const daily=babyAggregate_(archive,jstDay_(now,-27),jstDay_(now),coveredTo>=now-BABY.stale?coveredTo:now);
  return {
    lastFeedingAt:latest(BABY.feed),lastDiaperAt:latest(BABY.diaper),
    last24h:{feeding:recent.filter(r=>BABY.feed.includes(r.type)).length,diaper:recent.filter(r=>BABY.diaper.includes(r.type)).length,
      pee:recent.filter(r=>r.type==='Pee').length,poop:recent.filter(r=>r.type==='Poop').length,
      milkMl:milk.some(r=>r.value===null)?null:milk.reduce((n,r)=>n+r.value,0),complete:fullyCovered},
    timeline24h,daily,weight,weights,coverageDays:daily.filter(d=>d.status==='full').length,
    nextFeedingHint:median&&feeds.length?{time:babyIso_(feeds[feeds.length-1].ts+median),basis:'直近7日の授乳間隔の中央値',minutes:Math.round(median/60000)}:null
  };
}
