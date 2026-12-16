// Yahoo!の通知にある対象路線だけを追跡。生のメール・HTMLは保存しない。
const RAIL = Object.freeze({
  ids:Object.freeze({'京王線':'102','京王井の頭線':'108','JR山手線':'21','副都心線':'540'}),
  defaults:[['京王線','#DD0077',[]],['京王井の頭線','#1E3A8A',['井の頭線']],['JR山手線','#9ACD32',['山手線','ＪＲ山手線']],['副都心線','#9C5E31',['東京メトロ副都心線']]],
  head:['name','status','summary','asOf','since','url','monitoring','normalStreak','lastCheckedAt','errorStreak'],
  seen:['messageId','receivedAt'], minute:60000, day:86400000,
  host:'https://transit.yahoo.co.jp', source:'alerts-transit@mail.yahoo.co.jp'
});
function railUrl_(url) {
  const m=/^https:\/\/transit\.yahoo\.co\.jp\/(traininfo\/detail|diainfo)\/(\d{1,6})\/(\d{1,3})\/?$/.exec(url||'');
  if(!m)return null;
  const target=RAIL.host+'/diainfo/'+m[2]+'/'+m[3];
  const legacy=m[1]==='traininfo/detail';
  return {url:legacy?RAIL.host+'/traininfo/detail/'+m[2]+'/'+m[3]+'/':target,target,legacy,id:m[2],area:m[3]};
}
function railRouteUrl_(url,name){
  const valid=railUrl_(url), id=RAIL.ids[name];
  return valid&&id&&valid.id===id&&valid.area==='0'?valid:null;
}
function railTrim_(s){return String(s||'').trim().replace(/\s+/g,' ');}
function railDate_(m,now) {
  const year=Number(jstDay_(now).slice(0,4));
  for(const y of [year,year-1]){
    const d=y+'-'+String(+m[1]).padStart(2,'0')+'-'+String(+m[2]).padStart(2,'0');
    const t=jstMidnight_(d)+(+m[3]*60 + +m[4])*60000;
    if(t<=now&&jstDay_(t)===d&&+m[3]<24&&+m[4]<60)return t;
  }
  return null;
}
function railOccurred_(summary,at,fallback){
  const m=/^(\d{1,2}):(\d{2})頃/.exec(summary||'');
  if(!m||+m[1]>=24||+m[2]>=60||!at)return fallback;
  const t=jstMidnight_(jstDay_(at))+(+m[1]*60 + +m[2])*60000;
  return t>at?t-RAIL.day:t;
}
function railSender_(from){
  const s=String(from||'').trim().toLowerCase(), angle=/^[^<>]*<([^<>]+)>$/.exec(s);
  return (angle?angle[1]:s)===RAIL.source;
}
function railMail_(from,body,received,now,routes) {
  if(!railSender_(from))return null;
  const text=String(body||'').split(/\r?\n/), route=text.findIndex(l=>/^\s*路線名[：:]/.test(l));
  if(route<0)return null;
  const alias=railTrim_(text[route].replace(/^\s*路線名[：:]/,''));
  const match=routes.find(r=>r.name===alias||r.aliases.includes(alias));
  if(!match)return null;
  const stop=text.findIndex((l,i)=>i>route&&/^\s*[-－]{5,}/.test(l));
  const lines=text.slice(route+1,stop<0?undefined:stop);
  const dateIndex=lines.findIndex(l=>/^\s*[（(]\s*\d{1,2}月\d{1,2}日\s*\d{1,2}時\d{1,2}分現在\s*[)）]\s*$/.test(l));
  if(dateIndex<0)return null;
  const m=/(\d{1,2})月(\d{1,2})日\s*(\d{1,2})時(\d{1,2})分/.exec(lines[dateIndex]);
  const asOf=railDate_(m,now), summary=railTrim_(lines.slice(0,dateIndex).join(' ')).slice(0,200);
  if(!asOf||!summary||asOf<received-2*RAIL.day)return null;
  const marker=lines.findIndex((l,i)=>i>dateIndex&&l.includes('最新情報確認はこちら'));
  const url=marker<0?null:railRouteUrl_((lines[marker+1]||'').trim(),match.name);
  return {name:match.name,summary,asOf,received,url:url?url.url:''};
}
function railRoute_(name){return {name,status:'normal',summary:'',asOf:0,since:0,url:'',monitoring:false,normalStreak:0,lastCheckedAt:0,errorStreak:0};}
function railAlert_(line,mail){
  if(mail.asOf<=line.asOf)return;
  const active=line.status==='abnormal'&&line.monitoring;
  if(!active){line.since=mail.received;line.lastCheckedAt=0;line.errorStreak=0;line.url=mail.url;}
  else if(!line.url&&mail.url)line.url=mail.url;
  line.status='abnormal';line.monitoring=true;line.summary=mail.summary;line.asOf=mail.asOf;line.normalStreak=0;
}
function railPage_(html,names) {
  // 公式公開HTMLで確認した運行情報の枠に限定し、投稿・別路線を判定に使わない。
  // TODO(要確認): 本人の UrlFetchApp で現行HTMLを取得し、異常時の表記も確認する。
  const clean=s=>railTrim_(s.replace(/<!--[\s\S]*?-->/g,'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&'));
  html=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<style\b[\s\S]*?<\/style>/gi,'');
  const h=/<h1\b[^>]*>([\s\S]{1,400}?)<\/h1\s*>/i.exec(html);
  if(!h||!names.includes(clean(h[1])))return {status:'unknown'};
  const after=html.slice(h.index+h[0].length,h.index+h[0].length+24000);
  const status=/<div\b[^>]{0,400}\sid=(?:"mdServiceStatus"|'mdServiceStatus')[^>]*>\s*<dl\b[^>]*>([\s\S]{1,8000}?)<\/dl\s*>/i.exec(after);
  const before=status?clean(after.slice(0,status.index)):'';
  if(!status||!/\d{1,2}月\d{1,2}日\s*\d{1,2}時\d{1,2}分\s*更新/.test(before))return {status:'unknown'};
  const details=/^\s*<dt\b[^>]*>([\s\S]*?)<\/dt\s*>\s*<dd\b[^>]*>([\s\S]*?)<\/dd\s*>/i.exec(status[1]);
  if(!details)return {status:'unknown'};
  const title=clean(details[1]), summary=clean(details[2]);
  if(title==='平常運転'&&/^現在\s*[、､,]\s*事故\s*[・･]\s*遅延に関する情報はありません。$/.test(summary))return {status:'normal'};
  return /^(?:列車)?遅延$|^運転見合わせ$|^運転再開$|^運転状況$|^運休$/.test(title)&&summary.length>=4&&!/^現在.{0,8}遅延に関する情報はありません。/.test(summary)
    ?{status:'abnormal',summary:summary.slice(0,200)}:{status:'unknown'};
}
function railCheck_(line,result,now) {
  line.lastCheckedAt=now;
  if(result.status==='normal'){
    line.normalStreak++;
    line.errorStreak=0;
    if(line.normalStreak>=2){line.status='normal';line.monitoring=false;line.summary='';line.since=0;line.asOf=now;}
  }else if(result.status==='abnormal'){
    line.summary=result.summary;line.normalStreak=0;line.errorStreak=0;
  }else{
    line.normalStreak=0;line.errorStreak++;
  }
}
function railConfig_(props){
  const id=props.getProperty('SPREADSHEET_ID');
  if(!id)throw Error('transit_sheet_missing');
  const book=SpreadsheetApp.openById(id);
  const rows=trashRows_(trashSheet_(book,'config',TRASH.config,false),TRASH.config);
  const config=new Map();
  for(const [key,value] of rows){
    if(!['transit_gmail_label','line_color','transit_aliases'].includes(key))continue;
    if(config.has(key))throw Error('transit_config_duplicate');
    config.set(key,String(value));
  }
  const colors=JSON.parse(config.get('line_color')||'{}'), aliases=JSON.parse(config.get('transit_aliases')||'{}');
  const routes=RAIL.defaults.map(([name,color,more])=>({
    name,color:/^#[0-9a-f]{6}$/i.test(colors[name]||'')?colors[name]:color,
    aliases:[...more,...(Array.isArray(aliases[name])?aliases[name].filter(a=>typeof a==='string').map(railTrim_):[])]
  }));
  const all=routes.flatMap(r=>[...new Set([r.name,...r.aliases])]);
  if(new Set(all).size!==all.length)throw Error('transit_alias_conflict');
  return {book,routes,label:config.get('transit_gmail_label')||'Yahoo!路線情報'};
}
function railLoad_(sheet,routes){
  const states=new Map(routes.map(r=>[r.name,railRoute_(r.name)]));
  for(const row of trashRows_(sheet,RAIL.head)){
    const l=states.get(row[0]);if(!l)continue;
    RAIL.head.forEach((k,i)=>{
      if(k==='name')return;
      const v=row[i];
      l[k]=typeof l[k]==='number'?Math.max(0,Number(v)||0):typeof l[k]==='boolean'?String(v).toLowerCase()==='true':v;
    });
  }
  return states;
}
function railWrite_(sheet,head,rows){
  const n=Math.max(sheet.getLastRow()-1,rows.length);
  if(n>0){
    const matrix=rows.slice();while(matrix.length<n)matrix.push(head.map(()=>'')); 
    // シート上で式に解釈されうる文をプレーン文字として保存。
    sheet.getRange(2,1,n,head.length).setValues(matrix.map(row=>row.map(v=>typeof v==='string'&&/^[=+@-]/.test(v)?"'"+v:v)));
  }
}
function railPoll_(cfg,seen,now){
  const label=GmailApp.getUserLabelByName(cfg.label);
  if(!label)throw Error('transit_gmail_label_missing');
  const floor=now-2*RAIL.day, queue=[], added=new Map();
  let ended=false;
  for(let offset=0;offset<500&&!ended;offset+=50){
    const batch=label.getThreads(offset,50);
    if(!batch.length){ended=true;break;}
    const groups=GmailApp.getMessagesForThreads(batch);
    for(let i=0;i<batch.length;i++){
      if(batch[i].getLastMessageDate().getTime()<floor){ended=true;break;}
      for(const msg of groups[i]){
        const at=msg.getDate().getTime(), id=msg.getId();
        if(at<floor||at>now||seen.has(id)||added.has(id))continue;
        const from=msg.getFrom();
        if(!railSender_(from))continue;
        added.set(id,at);
        const m=railMail_(from,msg.getPlainBody(),at,now,cfg.routes);
        if(m)queue.push(m);
      }
    }
    if(batch.length<50)ended=true;
  }
  if(!ended)throw Error('transit_gmail_backlog');
  return {queue:queue.sort((a,b)=>a.asOf-b.asOf),added};
}
function railFetch_(line,route){
  // 過去に新URLが読み捨てられた路線も、対応表の同じ路線だけ回復確認する。
  const id=RAIL.ids[route.name];
  const known=railRouteUrl_(line.url||(id?RAIL.host+'/diainfo/'+id+'/0':''),route.name);
  if(!known)return {status:'unknown'};
  const opts={muteHttpExceptions:true,followRedirects:false};
  try{
    let response=UrlFetchApp.fetch(known.url,opts);
    if([301,302,303,307,308].includes(response.getResponseCode())){
      if(!known.legacy)return {status:'unknown'};
      const headers=response.getHeaders(), key=Object.keys(headers).find(n=>n.toLowerCase()==='location');
      const dest=key?headers[key]:'';
      if(dest!==known.target&&dest!==known.target.slice(RAIL.host.length))return {status:'unknown'};
      response=UrlFetchApp.fetch(known.target,opts);
    }
    const http=response.getResponseCode();
    if(http===403||http===429)return {status:'unknown',pause:true};
    return http===200?railPage_(response.getContentText(),[route.name,...route.aliases]):{status:'unknown'};
  }catch(_){return {status:'unknown'};}
}
function transitTick_(props,now) {
  if(props.getProperty('P7_TRANSIT_ENABLED')!=='true')return;
  const cfg=railConfig_(props);
  const lineSheet=trashSheet_(cfg.book,'transit_lines',RAIL.head,true);
  const seenSheet=trashSheet_(cfg.book,'transit_mail_seen',RAIL.seen,true);
  const states=railLoad_(lineSheet,cfg.routes);
  const seen=new Map(trashRows_(seenSheet,RAIL.seen).map(([id,at])=>[id,Number(at)]).filter(([id,at])=>id&&at>=now-2*RAIL.day));
  let polled=null;
  try{polled=railPoll_(cfg,seen,now);}catch(_){}
  if(polled)for(const mail of polled.queue)railAlert_(states.get(mail.name),mail);

  let pausedUntil=Number(props.getProperty('P7_TRANSIT_PAUSED_UNTIL'))||0;
  let attempted=false;
  for(const route of cfg.routes){
    const line=states.get(route.name);
    if(!line.monitoring)continue;
    if(now-line.since>=12*3600000){line.status='unknown';line.monitoring=false;continue;}
    if(props.getProperty('P7_TRANSIT_SCRAPE_ENABLED')!=='true')continue;
    if(now<pausedUntil||now-line.lastCheckedAt<(line.errorStreak>=3?15:5)*RAIL.minute)continue;
    if(attempted)Utilities.sleep(1000);
    const result=railFetch_(line,route);attempted=true;
    railCheck_(line,result,now);
    if(result.pause){pausedUntil=now+3600000;props.setProperty('P7_TRANSIT_PAUSED_UNTIL',String(pausedUntil));}
  }
  railWrite_(lineSheet,RAIL.head,[...states.values()].map(l=>RAIL.head.map(k=>l[k])));
  if(polled){
    for(const [id,at] of polled.added)seen.set(id,at);
    railWrite_(seenSheet,RAIL.seen,[...seen.entries()]);
    props.setProperty('P7_TRANSIT_MAIL_CHECKED_AT',String(now));
  }
}
function transitResponse_(now,props){
  const enabled=props.getProperty('P7_TRANSIT_ENABLED')==='true';
  const cfg=enabled?railConfig_(props):{routes:RAIL.defaults.map(([name,color])=>({name,color}))};
  const sheet=enabled?trashSheet_(cfg.book,'transit_lines',RAIL.head,false):null;
  const lines=railLoad_(sheet,cfg.routes);
  const checked=enabled?(Number(props.getProperty('P7_TRANSIT_MAIL_CHECKED_AT'))||0):0;
  const status=checked?(now-checked>=10*RAIL.minute?'stale':'ok'):'error';
  const iso=t=>t?new Date(t).toISOString():null;
  return {status,updatedAt:iso(checked),data:{mailCheckedAt:iso(checked),lines:cfg.routes.map(r=>{
    const l=lines.get(r.name);const state=status==='ok'&&['normal','abnormal','unknown'].includes(l.status)?l.status:'unknown';
    const summary=l.summary||'';
    return {name:r.name,color:r.color,status:state,
      statusLabel:state==='normal'?'平常運転':state==='unknown'?'確認できません':summary.includes('見合わせ')?'運転見合わせ':'遅延',
      summary,detail:summary.replace(/^\d{1,2}:\d{2}頃[、､,]?\s*/,''),
      occurredAt:iso(railOccurred_(summary,l.asOf,l.since)),asOf:iso(l.asOf),since:iso(l.since),
      lastCheckedAt:iso(l.lastCheckedAt),monitoring:l.monitoring};
  })}};
}
