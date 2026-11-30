import {z} from 'zod';
import {ConfigurationError} from './errors.js';
import {normalizeRestURL,restURLProblem} from './config-input.js';
const httpsURL=z.url().refine(s=>s.startsWith('https://'));
const schema=z.object({
 TELEGRAM_BOT_TOKEN:z.string().regex(/^\d+:[\w-]+$/),TELEGRAM_WEBHOOK_SECRET:z.string().regex(/^[A-Za-z0-9_-]{32,256}$/),
 APP_URL:httpsURL.refine(s=>{try{const u=new URL(s);return u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password;}catch{return false;}}),UPSTASH_REDIS_REST_URL:httpsURL,UPSTASH_REDIS_REST_TOKEN:z.string().min(1),
 QSTASH_TOKEN:z.string().min(1),QSTASH_CURRENT_SIGNING_KEY:z.string().min(1),QSTASH_NEXT_SIGNING_KEY:z.string().min(1),
 OWNER_TELEGRAM_ID:z.coerce.number().int().positive().optional(),OWNER_TELEGRAM_USERNAME:z.string().regex(/^[A-Za-z0-9_]{5,32}$/).optional(),
 GIGACHAT_CREDENTIALS:z.string().min(1),
}).refine(e=>Boolean(e.OWNER_TELEGRAM_ID||e.OWNER_TELEGRAM_USERNAME),{message:'Configure the editor owner',path:['OWNER_TELEGRAM_USERNAME']});
export function config(){
 const values=Object.fromEntries(Object.entries(process.env).map(([k,v])=>[k,v?.trim()]));
 values.UPSTASH_REDIS_REST_URL=normalizeRestURL(values.UPSTASH_REDIS_REST_URL);
 for(const key of ['OWNER_TELEGRAM_ID','OWNER_TELEGRAM_USERNAME'])if(!values[key])delete values[key];
 if(values.OWNER_TELEGRAM_USERNAME)values.OWNER_TELEGRAM_USERNAME=values.OWNER_TELEGRAM_USERNAME.replace(/^@/,'');
 const result=schema.safeParse(values);
 const restProblem=restURLProblem(values.UPSTASH_REDIS_REST_URL);
 if(!result.success||restProblem){
  const fields=result.success?[]:result.error.issues.map(i=>String(i.path[0]??'OWNER_TELEGRAM_USERNAME'));
  if(!values.OWNER_TELEGRAM_ID&&!values.OWNER_TELEGRAM_USERNAME)fields.push('OWNER_TELEGRAM_USERNAME');
  if(restProblem)fields.push('UPSTASH_REDIS_REST_URL');
  throw new ConfigurationError([...new Set(fields)],restProblem?{UPSTASH_REDIS_REST_URL:restProblem}:{});
 }
 return result.data;
}
export const RETENTION=90*24*3600;
