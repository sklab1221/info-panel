// シートごとのヘッダーを確認し、型の揺れを避けるため表示値を読む。
function trashSheet_(book,name,header,create) {
  let sheet=book.getSheetByName(name);
  if(!sheet&&create){sheet=book.insertSheet(name);sheet.getRange(1,1,1,header.length).setValues([header]);}
  if(!sheet)return null;
  const actual=sheet.getRange(1,1,1,header.length).getDisplayValues()[0];
  if(header.some((v,i)=>actual[i]!==v))throw Error('trash_invalid_headers');
  return sheet;
}
function trashRows_(sheet,header) {
  return sheet&&sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,header.length)
    .getDisplayValues().filter(r=>r.some(Boolean)):[];
}
function trashConfig_(book) {
  const cfg=trashSheet_(book,'config',TRASH.config,false);
  const rows=trashRows_(cfg,TRASH.config).filter(r=>r[0]==='trash_windows');
  if(rows.length!==1)throw Error('trash_config_missing');
  const overrides=trashSheet_(book,'trash_overrides',TRASH.overrides,false);
  return {rules:trashRules_(rows[0][1]),overrides:trashOverrideRows_(trashRows_(overrides,TRASH.overrides))};
}
function trashReadCity_(sheet) {
  const city=Object.create(null);
  for(const [day,items] of trashRows_(sheet,TRASH.city)){
    const date=trashDate_(day);
    if(Object.prototype.hasOwnProperty.call(city,date)||!items)throw Error('trash_invalid_city_row');
    city[date]=trashItems_(items);
  }
  return city;
}
function trashResponse_(now,props) {
  const id=props.getProperty('SPREADSHEET_ID');
  const unconfigured={now:null,next:null,upcoming:[],notices:[],message:'市のデータ未設定'};
  if(!id)return {status:'error',updatedAt:null,data:unconfigured};
  const today=jstDay_(now),min=trashShift_(today,-1),max=trashShift_(today,14);
  const stored='P3_TRASH_SNAPSHOT';
  const identity=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,id));
  const cache=CacheService.getScriptCache(), key='p3:trash:'+identity;
  const get=k=>{try{return cache.get(k);}catch(_){return null;}};
  const put=(k,v,ttl)=>{try{cache.put(k,v,ttl);}catch(_){}};
  let entry, configError=false;
  try {entry=JSON.parse(get(key)||props.getProperty(stored));}catch(_){}
  if(entry&&entry.identity!==identity)entry=null;
  let failed=get(key+':retry')==='1';
  if(!failed&&(!entry||now-entry.at>=TRASH.ttl*1000||entry.min>min||entry.max<max)) {
    const lock=LockService.getScriptLock();
    if(lock.tryLock(450))try {
      // 同時起動時は、他の実行が取得した値を使う。
      const hit=JSON.parse(get(key)||'null');
      if(hit&&now-hit.at<TRASH.ttl*1000&&hit.min<=min&&hit.max>=max)entry=hit;
      else if(!(failed=get(key+':retry')==='1')) {
        const book=SpreadsheetApp.openById(id);
        const all=trashReadCity_(trashSheet_(book,'trash_city',TRASH.city,false));
        if(!Object.keys(all).length){
          cache.remove(key);props.deleteProperty(stored);
          return {status:'error',updatedAt:null,data:unconfigured};
        }
        const config=trashConfig_(book), city={};
        // 当日をまたぐ時間帯と、詳細14日目の収集日を含める。
        const upper=trashShift_(max,1);
        for(const d of Object.keys(all))if(d>=min&&d<=upper)city[d]=all[d];
        entry={identity,at:now,min,max:trashShift_(max,1),city,rules:config.rules,
          overrides:config.overrides.filter(o=>o.date>=min&&o.date<=upper)};
        const payload=JSON.stringify(entry);
        put(key,payload,TRASH.ttl);
        try {
          if(Utilities.newBlob(payload).getBytes().length<=8500)props.setProperty(stored,payload);
          else props.deleteProperty(stored);
        }catch(_){}
      }
    }catch(error){
      configError=['trash_config_missing','trash_invalid_config','trash_invalid_headers','trash_invalid_override','trash_invalid_time','trash_unknown_category','trash_invalid_date'].includes(error.message);
      failed=true;
      put(key+':retry','1',60);
    }finally{lock.releaseLock();}
  }
  if(!entry)return {status:'error',updatedAt:null,data:configError?{...unconfigured,message:'ごみ出し設定を確認してください'}:unconfigured};
  // 「いま」はキャッシュせず、同じ観測値でも要求時刻ごとに計算し直す。
  try {
    const data=trashView_(entry,now);
    const status=!entry.city[today]?'error':failed||now-entry.at>TRASH.ttl*2000||entry.min>min||entry.max<max?'stale':'ok';
    return {status,updatedAt:new Date(entry.at).toISOString(),data};
  }catch(_){return {status:'error',updatedAt:null,data:{...unconfigured,message:'ごみ出し設定を確認してください'}};}
}
function refreshTrashCache() {
  const props=PropertiesService.getScriptProperties(), id=setting_(props,'SPREADSHEET_ID');
  const identity=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,id));
  CacheService.getScriptCache().removeAll(['p3:trash:'+identity,'p3:trash:'+identity+':retry']);
  props.deleteProperty('P3_TRASH_SNAPSHOT');
}
