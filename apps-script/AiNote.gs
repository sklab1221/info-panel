// 本人の記録のみ。生成やAI呼び出しは行わない。
const AI_NOTE_MAX_AGE=48*3600000;
function aiNoteTimestamp_(value){
  if(value instanceof Date)return value.getTime();
  // シートの日時セルを推奨。文字列なら時差が明示されたISO形式だけを受け付ける。
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return NaN;
  const y=Number(value.slice(0,4)),m=Number(value.slice(5,7)),d=Number(value.slice(8,10));
  const check=new Date(Date.UTC(y,m-1,d));
  if(check.getUTCFullYear()!==y||check.getUTCMonth()!==m-1||check.getUTCDate()!==d)return NaN;
  return Date.parse(value);
}
function aiNoteSection_(now,props){
  const id=props.getProperty('SPREADSHEET_ID');
  if(!id)return null;
  const sheet=SpreadsheetApp.openById(id).getSheetByName('ai_note');
  if(!sheet)return null;
  const [raw,at]=sheet.getRange('A1:B1').getValues()[0];
  const text=typeof raw==='string'?raw.replace(/[（(]\s*記録の傾向であり、診断ではありません[。.]?\s*[）)]/g,'').replace(/記録の傾向であり、診断ではありません。/g,'').trim():'';
  if(!text||Array.from(text).length>200)return null;
  const updated=aiNoteTimestamp_(at);
  if(!Number.isFinite(updated)||updated>now||now-updated>AI_NOTE_MAX_AGE)return null;
  const updatedAt=new Date(updated).toISOString();
  return {status:'ok',updatedAt,data:{text,updatedAt}};
}
