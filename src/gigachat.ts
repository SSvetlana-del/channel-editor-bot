import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rootCertificates } from 'node:tls';
import { Agent, EnvHttpProxyAgent, fetch as secureFetch, type Dispatcher } from 'undici';
import { z } from 'zod';
import { gigaFailure,ServiceError } from './errors.js';
import { completeWithFallback,configuredBase,type GigaBase,type GigaRequestBudget } from './gigachat-api.js';
import {functionSchema,runStructured,type JSONSchema} from './structured.js';

let cachedToken: { token: string; until: number } | undefined;
let dispatcher: Dispatcher | undefined;
let activeBase:GigaBase|undefined;
function transport() {
  if (!dispatcher) {
    const extra = process.env.GIGACHAT_CA_BASE64
      ? Buffer.from(process.env.GIGACHAT_CA_BASE64, 'base64').toString('utf8')
      : process.env.GIGACHAT_CA_FILE ? readFileSync(process.env.GIGACHAT_CA_FILE, 'utf8') : readFileSync(new URL('../certs/russian_trusted_root_ca.pem', import.meta.url), 'utf8');
    const inherited = process.env.NODE_EXTRA_CA_CERTS ? readFileSync(process.env.NODE_EXTRA_CA_CERTS, 'utf8') : '';
    const ca = [...rootCertificates, ...(inherited ? [inherited] : []), ...(extra ? [extra] : [])];
    dispatcher = process.env.HTTPS_PROXY || process.env.HTTP_PROXY
      ? new EnvHttpProxyAgent({ requestTls: { ca }, proxyTls: { ca } })
      : new Agent({ connect: { ca } });
  }
  return dispatcher;
}
async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.until > Date.now() + 60_000) return cachedToken.token;
  const credentials = process.env.GIGACHAT_CREDENTIALS;
  if (!credentials?.trim()) throw new ServiceError('GIGA_MISSING_CREDENTIALS','Не заполнена GIGACHAT_CREDENTIALS в Vercel.');
  if (/^Basic\s/i.test(credentials.trim())) throw new ServiceError('GIGA_KEY_PREFIX','Удалите префикс Basic из GIGACHAT_CREDENTIALS в Vercel и выполните Redeploy.');
  let response;
  try { response = await secureFetch('https://ngw.devices.sberbank.ru:9443/api/v2/oauth', {
    method: 'POST', dispatcher: transport(), signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Basic ${credentials.trim()}`, RqUID: randomUUID(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ scope: process.env.GIGACHAT_SCOPE?.trim() || 'GIGACHAT_API_PERS' }).toString(),
  }); } catch(error) { throw gigaFailure('oauth',undefined,error); }
  if (!response.ok) { await response.body?.cancel(); throw gigaFailure('oauth',response.status); }
  const parsed = z.object({ access_token: z.string(), expires_at: z.number() }).parse(await response.json());
  cachedToken = { token: parsed.access_token, until: parsed.expires_at };
  return parsed.access_token;
}
async function complete(system:string,input:unknown,extra:Record<string,unknown>={},budget?:GigaRequestBudget,attachments?:string[],model?:string){
 const token=await accessToken();let result;
 try{
  result=await completeWithFallback(token,{model:model||process.env.GIGACHAT_MODEL?.trim()||'GigaChat',temperature:0.1,max_tokens:2500,
   messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(input),...(attachments?.length?{attachments}:{})}],...extra,
  },activeBase??configuredBase(process.env.GIGACHAT_BASE_URL),(url,init)=>secureFetch(url,{...init,dispatcher:transport()}),budget);
 }catch(error){if(error instanceof ServiceError&&error.code==='GIGA_COMPLETION_HTTP_401')cachedToken=undefined;throw error;}
 activeBase=result.base;
 const reply=z.object({choices:z.array(z.object({message:z.object({content:z.string().nullable().optional(),function_call:z.object({name:z.string(),arguments:z.unknown()}).optional()}),finish_reason:z.string().optional()})).min(1)}).parse(result.data).choices[0]!;
 return {...reply,requestId:result.requestId,base:result.base};
}
export async function gigaText(system:string,input:unknown,options?:{budgetMs?:number;maxTokens?:number}):Promise<string>{
 const timeout=options?.budgetMs??40000;
 const budget:GigaRequestBudget={deadline:Date.now()+timeout,timeoutMs:Math.min(30000,timeout),timeoutRetriesLeft:0};
 const reply=await complete(system,input,{function_call:'none',max_tokens:options?.maxTokens??1200},budget);
 if(reply.finish_reason==='blacklist')throw new ServiceError('GIGA_OUTPUT_BLOCKED','Гигачат отклонил обработку материала. Исходники сохранены.');
 if(reply.finish_reason==='length')throw new ServiceError('EDITOR_TEXT_TRUNCATED','Ответ редактора оборвался. Материалы сохранены; можно собрать пост заново.');
 if(reply.message.function_call||!reply.message.content?.trim())throw new ServiceError('EDITOR_TEXT_EMPTY','Редактор не вернул текст поста. Материалы сохранены.');
 return reply.message.content.trim();
}
export async function gigaJSON<T>(system:string,input:unknown,schema:z.ZodType<T>,options?:{budgetMs:number}):Promise<T>{
 const spec=z.toJSONSchema(schema) as JSONSchema;
 const budget:GigaRequestBudget={deadline:Date.now()+(options?.budgetMs??70000),timeoutMs:Math.min(35000,options?.budgetMs??70000),timeoutRetriesLeft:0};
 let mode:'function'|'json_schema'='function';let fallbackUsed=false;
 return runStructured(schema,async(repair,attempt)=>{
  if(repair&&mode==='json_schema'&&!fallbackUsed){mode='function';fallbackUsed=true;}
  const payload=repair?{originalInput:input,previousOutput:repair.previous,validationIssues:repair.issues,validationSchema:spec}:input;
  const instructions=system+' Верни только структурированный результат по схеме. '+(repair?'Исправь перечисленные validationIssues; сохрани факты, не заполняй пробелы выдумками. ':'');
  const options=()=>mode==='function'?{max_tokens:attempt?4000:2500,function_call:{name:'provide_result'},functions:[{name:'provide_result',description:'Return the validated editorial result.',parameters:functionSchema(spec)}]}:{max_tokens:attempt?4000:2500,function_call:'none',response_format:{type:'json_schema',schema:spec,strict:true}};
  let reply;
  try{reply=await complete(instructions,payload,options(),budget);}
  catch(e){
   if(!fallbackUsed&&e instanceof ServiceError&&['GIGA_COMPLETION_HTTP_400','GIGA_COMPLETION_HTTP_422'].includes(e.code)){fallbackUsed=true;mode=mode==='function'?'json_schema':'function';reply=await complete(instructions,payload,options(),budget);}else throw e;
  }
  if(reply.finish_reason==='blacklist')throw new ServiceError('GIGA_OUTPUT_BLOCKED','Гигачат отклонил обработку материала. Исходники сохранены.');
  const call=reply.message.function_call;if(call&&call.name!=='provide_result')throw new ServiceError('GIGA_UNEXPECTED_FUNCTION','Гигачат вернул неизвестный формат ответа.');
  return {value:call?.arguments??reply.message.content??'',finishReason:reply.finish_reason};
 });
}
