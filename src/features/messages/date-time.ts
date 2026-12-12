// Explicit UTC offsets avoid silently choosing the wrong occurrence at a DST transition.
export function parseSentAt(wallTime: string, offset: string): string | null {
 const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(wallTime);
 const zone=/^([+-])(\d{2}):(\d{2})$/.exec(offset);
 if(!match || !zone) return null;
 const [,year,month,day,hour,minute,second="0",fraction="0"]=match;
 const parts=[Number(year),Number(month),Number(day),Number(hour),Number(minute),Number(second),Number(fraction.padEnd(3,"0"))];
 const [y,m,d,h,min,s,ms]=parts;
 if(y<1 || m<1 || m>12 || d<1 || d>31 || h>23 || min>59 || s>59) return null;
 const check=new Date(0); check.setUTCFullYear(y,m-1,d);check.setUTCHours(h,min,s,ms);
 if(check.getUTCFullYear()!==y || check.getUTCMonth()!==m-1 || check.getUTCDate()!==d) return null;
 const zh=Number(zone[2]),zm=Number(zone[3]);
 if(zh>14 || zm>59 || (zh===14 && zm!==0)) return null;
 const shift=(zh*60+zm)*(zone[1]==="+"?1:-1);
 return new Date(check.getTime()-shift*60000).toISOString();
}
export function localDateFields(instant: string) {
 const date=new Date(instant);
 const pad=(n:number)=>String(n).padStart(2,"0");
 const offsetMinutes=-date.getTimezoneOffset();
 const abs=Math.abs(offsetMinutes);
 return {
  wallTime:`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3,"0")}`,
  offset:`${offsetMinutes<0?"-":"+"}${pad(Math.floor(abs/60))}:${pad(abs%60)}`
 };
}
