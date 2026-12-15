// 外部サービスには必要なデータだけを問い合わせる。
function weather_(now,props) {
  const coordinate=(key,limit)=>{
    const s=setting_(props,key), n=Number(s);
    if(!/^[+-]?\d+(?:\.\d+)?$/.test(s)||!Number.isFinite(n)||Math.abs(n)>limit)throw new Error('invalid_coordinates');
    return n;
  };
  const query={
    latitude:coordinate('WEATHER_LATITUDE',90),longitude:coordinate('WEATHER_LONGITUDE',180),
    timezone:SETTINGS.timezone,forecast_days:7,
    daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    hourly:'weather_code,temperature_2m,precipitation_probability'
  };
  const url='https://api.open-meteo.com/v1/forecast?'+Object.keys(query).map(k=>k+'='+encodeURIComponent(query[k])).join('&');
  const response=UrlFetchApp.fetchAll([{url,method:'get',muteHttpExceptions:true}])[0];
  if(response.getResponseCode()!==200)throw new Error('weather_unavailable');
  return weatherData_(JSON.parse(response.getContentText()),now);
}
function weatherData_(source,now) {
  if(!source||source.timezone!==SETTINGS.timezone)throw new Error('weather_timezone');
  const d=source.daily,h=source.hourly;
  function columns(table,keys) {
    if(!table||!Array.isArray(table.time)||keys.some(k=>!Array.isArray(table[k])||table[k].length!==table.time.length))throw new Error('weather_columns');
    const map=new Map();
    table.time.forEach((t,i)=>{if(map.has(t))throw new Error('weather_duplicate');map.set(t,keys.map(k=>table[k][i]));});
    return map;
  }
  const dailyRows=columns(d,['weather_code','temperature_2m_max','temperature_2m_min','precipitation_probability_max']);
  const hourlyRows=columns(h,['weather_code','temperature_2m','precipitation_probability']);
  function row(map,key){
    const values=map.get(key);
    if(!values||!Number.isInteger(values[0])||values[0]<0||!values.slice(1,-1).every(Number.isFinite))throw new Error('weather_values');
    const p=values[values.length-1];
    if(p!==null&&(!Number.isFinite(p)||p<0||p>100))throw new Error('weather_probability');
    return values;
  }
  const daily=[],hourly=[];
  for(let i=0;i<7;i++){
    const date=jstDay_(now,i);
    const [code,high,low,precipitationProbability]=row(dailyRows,date);
    daily.push({date,code,high,low,precipitationProbability});
    if(i<2)for(let j=0;j<24;j++){
      const key=date+'T'+String(j).padStart(2,'0')+':00';
      const [code,temperature,precipitationProbability]=row(hourlyRows,key);
      hourly.push({time:key+':00+09:00',code,temperature,precipitationProbability});
    }
  }
  return {daily,hourly};
}
function calendar_(now,props) {
  const cal=CalendarApp.getCalendarById(setting_(props,'CALENDAR_ID'));
  if(!cal)throw new Error('calendar_unavailable');
  const today=jstDay_(now);
  const start=jstMidnight_(today),end=start+SETTINGS.day;
  const zone=cal.getTimeZone();
  // 日時予定はJSTウィンドウ、終日は元カレンダーのカレンダー日付をJSTに再解釈する。
  const candidates=cal.getEvents(new Date(start),new Date(end));
  if(zone!==SETTINGS.timezone) {
    // getEventsForDay は元カレンダーの暦日で検索する。正午のJSTではUTC+14の
    // 境界に届かないことがあるため、元カレンダーの当日を確実に含むよう前後も照会する。
    for(const shift of [-1,0,1]){
      const date=new Date(start+12*3600000+shift*SETTINGS.day);
      for(const event of cal.getEventsForDay(date))if(event.isAllDayEvent())candidates.push(event);
    }
  }
  const unique=new Map();
  for(const e of candidates){
    const allDay=e.isAllDayEvent();
    const date=(instant)=>jstMidnight_(Utilities.formatDate(instant,zone,'yyyy-MM-dd'));
    const a=allDay?date(e.getStartTime()):e.getStartTime().getTime();
    const b=allDay?date(e.getEndTime()):e.getEndTime().getTime();
    if(!Number.isFinite(a)||!Number.isFinite(b)||b<a||a>=end||(b<=start&&!(a===b&&a===start)))continue;
    const title=e.getTitle(),key=JSON.stringify([title,a,b]);
    if(!unique.has(key))unique.set(key,{title,start:new Date(a).toISOString(),end:new Date(b).toISOString(),allDay,location:e.getLocation()||''});
  }
  return {events:Array.from(unique.values()).sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end)||a.title.localeCompare(b.title,'ja'))};
}
