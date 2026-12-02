export function parseSchedule(text:string,now=Date.now()):number{
 const m=/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(text.trim());
 if(!m)throw new Error('Введите дату по Москве: ГГГГ-ММ-ДД ЧЧ:ММ.');
 const [y,mo,d,h,mi]=m.slice(1).map(Number) as [number,number,number,number,number];
 const utc=Date.UTC(y,mo-1,d,h-3,mi);const check=new Date(utc+3*3600000);
 if(check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d||check.getUTCHours()!==h||check.getUTCMinutes()!==mi)throw new Error('Проверьте дату и время.');
 if(utc<now+60000||utc>now+7*24*3600000)throw new Error('Выберите время от одной минуты до семи дней вперёд.');
 return utc;
}
export function displayTime(value:number){return new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(value)+' МСК';}

export function todayInMoscow(now=new Date()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
