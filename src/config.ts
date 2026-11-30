import {z} from 'zod';
const schema=z.object({
 TELEGRAM_BOT_TOKEN:z.string().regex(/^\d+:[\w-]+$/),TELEGRAM_WEBHOOK_SECRET:z.string().regex(/^[A-Za-z0-9_-]{32,256}$/),
 APP_URL:z.url().refine(s=>s.startsWith('https://')),UPSTASH_REDIS_REST_URL:z.url(),UPSTASH_REDIS_REST_TOKEN:z.string().min(1),
 QSTASH_TOKEN:z.string().min(1),QSTASH_CURRENT_SIGNING_KEY:z.string().min(1),QSTASH_NEXT_SIGNING_KEY:z.string().min(1),
 OWNER_TELEGRAM_ID:z.coerce.number().int().positive().optional(),OWNER_TELEGRAM_USERNAME:z.string().regex(/^[A-Za-z0-9_]{5,32}$/).optional(),
 GIGACHAT_CREDENTIALS:z.string().min(1),
}).refine(e=>Boolean(e.OWNER_TELEGRAM_ID||e.OWNER_TELEGRAM_USERNAME),'Configure the editor owner');
export function config(){return schema.parse(process.env);}
export const RETENTION=90*24*3600;
