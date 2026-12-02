export interface FailureDiagnostics {task:string;reason:string;factIssues?:string[];issues:{code:string;path:string;received?:string}[];selection?:{sources:number;candidates:number;eligible:number;accepted:number;rejected:number;unavailable:number;pending:number}}
export class ServiceError extends Error {
 constructor(public code:string,public hint:string,public diagnostics?:FailureDiagnostics,public research?:import('./types.js').ResearchResult){super(hint);this.name='ServiceError';}
}
export class ConfigurationError extends Error {
 constructor(public fields:string[],public problems:Record<string,string>={}){super('Invalid application configuration');this.name='ConfigurationError';}
}
export function networkCode(error:unknown):string {
 const seen=new Set<unknown>();let current=error;
 while(current&&typeof current==='object'&&!seen.has(current)){
  seen.add(current);const e=current as {code?:string;name?:string;cause?:unknown};
  if(e.code==='ENOENT')return 'CA_FILE_MISSING';
  if(e.code&&/CERT|TLS|SSL|ISSUER|SELF_SIGNED/.test(e.code))return 'TLS_ERROR';
  if(e.name==='TimeoutError'||e.name==='AbortError'||e.code&&/TIMEOUT|TIMEDOUT/.test(e.code))return 'TIMEOUT';
  if(e.code==='ENOTFOUND'||e.code==='EAI_AGAIN')return 'DNS_ERROR';
  current=e.cause;
 }
 return 'NETWORK_ERROR';
}
export function gigaFailure(phase:'oauth'|'completion',status?:number,error?:unknown):ServiceError {
 const code=`GIGA_${phase.toUpperCase()}_${status?`HTTP_${status}`:networkCode(error)}`;
 let hint='Не удалось связаться с Гигачатом. Повторите позже.';
 if(status===401)hint=phase==='oauth'?'Гигачат не принял ключ авторизации. Проверьте GIGACHAT_CREDENTIALS: нужен ключ API без префикса Basic, не временный access_token.':'Гигачат не принял токен доступа. Проверьте ключ и GIGACHAT_SCOPE.';
 else if(status===402||status===429)hint='Гигачат сообщил об ограничении запросов или баланса. Проверьте доступный пакет API в личном кабинете.';
 else if(status===403)hint='Гигачат запретил доступ. Проверьте, что GIGACHAT_SCOPE соответствует вашему ключу и доступ к API активен.';
 else if(status===404)hint='Гигачат вернул 404: адрес API или модель недоступны. Нужна проверка совместимого адреса и списка моделей.';
 else if(status===400||status===422)hint='Гигачат отклонил формат запроса. Нужна проверка параметров API.';
 else if(!status){
  const reason=networkCode(error);
  if(reason==='CA_FILE_MISSING')hint='На сервере не найден сертификат Гигачата. Требуется исправление сборки.';
  else if(reason==='TLS_ERROR')hint='Не прошла проверка сертификата Гигачата. Требуется проверка TLS-настроек сервера.';
  else if(reason==='TIMEOUT')hint='Гигачат не ответил за отведенное время. Попробуйте позже.';
 }
 return new ServiceError(code,hint);
}
