// 公開原本の全年度を検証してから、同年度だけを置換する。
function parseTrashCity_(body,fiscalYear,area) {
  const lines=body.normalize('NFKC').replace(/^\uFEFF/,'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  if(!Number.isInteger(fiscalYear)||fiscalYear<2019||!Number.isInteger(area)||!lines[0]||
     !lines[0].includes(fiscalYear+'年度版')||lines[1]!=='調布市ごみリサイクルカレンダー'||
     !lines[2]||!new RegExp('^第'+area+'地区(?:[(]|$)').test(lines[2]))throw Error('trash_source_header');
  const rows=new Map(), months=new Set();
  let y,m,index=0;
  for(const line of lines.slice(3)){
    const month=/^令和(\d+)年\s+(\d{1,2})月$/.exec(line);
    if(month){
      y=2018+Number(month[1]);m=Number(month[2]);
      if(index>=12||m!==(index+3)%12+1||y!==(index<9?fiscalYear:fiscalYear+1))throw Error('trash_source_month');
      months.add(y+'-'+m);
      index++;
      continue;
    }
    const row=/^(\d{1,2})日\s+([日月火水木金土])曜日\s+(.+)$/.exec(line);
    if(!row||!index)throw Error('trash_source_line');
    const date=trashDate_(y+'-'+String(m).padStart(2,'0')+'-'+String(Number(row[1])).padStart(2,'0'));
    if(rows.has(date)||'日月火水木金土'[trashWeekday_(date)]!==row[2])throw Error('trash_source_date');
    rows.set(date,trashItems_(row[3]));
  }
  if(months.size!==12)throw Error('trash_source_incomplete');
  const from=fiscalYear+'-04-01',end=(fiscalYear+1)+'-04-01',all=[];
  for(let d=from;d<end;d=trashShift_(d,1)){
    const weekday=trashWeekday_(d);
    // 元ファイルは土日の収集なしを省略し、平日の休止は明示する。
    if(weekday>0&&weekday<6&&!rows.has(d))throw Error('trash_source_missing_weekday');
    const items=rows.get(d)||[];
    all.push([d,items.length?items.join('、'):'収集なし']);
  }
  return all;
}
function fetchTrashCity_() {
  // 任意URLの入力は受け取らない。年度変更時には公式原本の形式を再照合する。
  const r=UrlFetchApp.fetch(TRASH.source,{muteHttpExceptions:true,followRedirects:false});
  if(r.getResponseCode()!==200)throw Error('trash_source_unavailable');
  return parseTrashCity_(r.getContentText('UTF-8'),2026,4);
}
function importTrashCity() {
  return importTrashCity_(true);
}
function previewTrashCityImport() {
  return importTrashCity_(false);
}
function importTrashCity_(apply) {
  const incoming=fetchTrashCity_();
  const summary={days:incoming.length,from:incoming[0][0],through:incoming[incoming.length-1][0],written:false};
  if(!apply)return summary;
  const props=PropertiesService.getScriptProperties(),id=setting_(props,'SPREADSHEET_ID');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book=SpreadsheetApp.openById(id),sheet=trashSheet_(book,'trash_city',TRASH.city,true);
    const current=trashReadCity_(sheet);
    for(const [d,items] of incoming)current[d]=trashItems_(items);
    const rows=Object.keys(current).sort().map(d=>[d,current[d].length?current[d].join('、'):'収集なし']);
    trashWrite_(sheet,TRASH.city,rows);
    SpreadsheetApp.flush();
    refreshTrashCache();
    summary.written=true;
    return summary;
  }finally{lock.releaseLock();}
}
function trashWrite_(sheet,header,rows) {
  const size=Math.max(1+rows.length,sheet.getLastRow()),cols=header.length;
  const maxRows=sheet.getMaxRows(), maxCols=sheet.getMaxColumns();
  if(maxRows<size)sheet.insertRowsAfter(maxRows,size-maxRows);
  if(maxCols<cols)sheet.insertColumnsAfter(maxCols,cols-maxCols);
  const values=[header,...rows];
  while(values.length<size)values.push(Array(cols).fill(''));
  const range=sheet.getRange(1,1,size,cols);
  range.setNumberFormat('@');
  range.setValues(values);
}
function auditTrashAlignment() {
  const props=PropertiesService.getScriptProperties(),id=setting_(props,'SPREADSHEET_ID'),lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book=SpreadsheetApp.openById(id);
    const city=trashReadCity_(trashSheet_(book,'trash_city',TRASH.city,false));
    const dates=Object.keys(city).sort();
    if(!dates.length)throw Error('trash_city_not_imported');
    const {rules}=trashConfig_(book);
    // 年1回の点検は、臨時上書きを除いた通常ルールとの比較にする。
    const {notices}=trashCompute_(city,rules,[],dates[0],dates[dates.length-1]);
    const rows=notices.filter(n=>n.type==='no_window'||n.type==='not_allowed')
      .map(n=>[n.date,n.type==='no_window'?'排出時間帯なし':'時間帯で対象外',n.items.join('、'),n.message]);
    trashWrite_(trashSheet_(book,'trash_audit',TRASH.audit,true),TRASH.audit,rows);
    SpreadsheetApp.flush();
    return {count:rows.length};
  }finally{lock.releaseLock();}
}
