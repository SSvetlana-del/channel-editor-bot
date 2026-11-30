export type RestURLProblem='missing'|'multiple_values'|'redis_connection'|'wrong_variable'|'not_https'|'invalid_url'|'root_required'|'dashboard_url';
/** Handle a single copied .env assignment; never extract a value from multiple lines. */
export function normalizeRestURL(raw:string|undefined){
 if(raw===undefined)return undefined;let value=raw.trim();
 if(/[\r\n]/.test(value))return value;
 for(let n=0;n<3;n++){
  value=value.replace(/^(?:export\s+)?UPSTASH_REDIS_REST_URL\s*=\s*/,'').trim();
  if(value.length>=2&&['"',"'",'`'].includes(value[0]!)&&value.at(-1)===value[0])value=value.slice(1,-1).trim();
 }
 if(/^[a-z0-9][a-z0-9.-]*\.upstash\.io\/?$/i.test(value))value='https://'+value;
 return value.replace(/^https:\/\//i,'https://');
}
export function restURLProblem(value:string|undefined):RestURLProblem|undefined{
 if(!value)return 'missing';
 if(/[\r\n]/.test(value))return 'multiple_values';
 if(/^rediss?:\/\//i.test(value))return 'redis_connection';
 if(/^(?:export\s+)?[A-Z][A-Z0-9_]*\s*=/.test(value))return 'wrong_variable';
 if(!value.startsWith('https://'))return 'not_https';
 try{
  const url=new URL(value);
  if(url.hostname==='console.upstash.com'||url.hostname==='upstash.com'||url.hostname==='www.upstash.com')return 'dashboard_url';
  if(url.pathname!=='/'||url.search||url.hash||url.username||url.password)return 'root_required';
 }catch{return 'invalid_url';}
}
export const restURLHints:Record<RestURLProblem,string>={
 missing:'Значение UPSTASH_REDIS_REST_URL в Production пустое.',
 multiple_values:'В поле URL вставлено несколько строк. Скопируйте только REST URL базы, а не весь блок настроек.',
 redis_connection:'В поле попала строка подключения Redis. Откройте базу в Upstash → REST API и скопируйте UPSTASH_REDIS_REST_URL, начинающийся с https://.',
 wrong_variable:'В поле URL вставлена строка с другим названием переменной. Разнесите REST URL и REST TOKEN в отдельные поля.',
 not_https:'Значение в поле URL не является HTTPS-адресом. Скопируйте REST URL базы; REST TOKEN должен быть в отдельной переменной UPSTASH_REDIS_REST_TOKEN.',
 invalid_url:'Адрес REST API содержит лишние символы. Скопируйте его кнопкой Copy рядом с UPSTASH_REDIS_REST_URL в Upstash.',
 root_required:'Нужен базовый REST URL без команд, пути, параметров и пароля внутри адреса.',
 dashboard_url:'Скопирован адрес кабинета Upstash. Нужен REST URL конкретной базы из раздела REST API.',
};
