import {Client} from '@upstash/qstash';
import {config} from './config.js';
import type {Work} from './types.js';
export interface QueuePort {enqueue(work:Work,when?:number):Promise<void>}
export class Queue implements QueuePort {
 async enqueue(work:Work,when?:number){const c=config();await new Client({token:c.QSTASH_TOKEN}).publish({url:`${c.APP_URL.replace(/\/$/,'')}/api/worker`,body:JSON.stringify(work),headers:{'Content-Type':'text/plain'},deduplicationId:work.type==='drain'?`drain-${work.owner}-${work.nonce}`:`publish-${work.id}-${work.version}-${work.token}`,...(when?{notBefore:Math.ceil(when/1000)}:{}),retries:10,retryDelay:'10000',timeout:300,redact:{body:true}});}
}
