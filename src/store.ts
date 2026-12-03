import {ServiceError} from './errors.js';
import {FREE_GENERATIONS,LIMIT_MESSAGE} from './onboarding.js';
import {Redis} from '@upstash/redis';
import {config,RETENTION} from './config.js';
import type {Draft,Profile,Update,PendingNote} from './types.js';
export interface StorePort {
 generations(owner:number):Promise<number>;saveGenerated(draft:Draft,generation:string,unlimited:boolean):Promise<void>;
 owner(user:{id:number;username?:string}):Promise<boolean>;
 profile(owner:number):Promise<Profile|null>;saveProfile(owner:number,profile:Profile):Promise<void>;
 draft(id:string):Promise<Draft|null>;saveDraft(draft:Draft):Promise<void>;deleteDraft(id:string,owner:number,profile:Profile):Promise<void>;
 note(id:string):Promise<PendingNote|null>;saveNote(note:PendingNote):Promise<void>;
 putUpdate(owner:number,update:Update):Promise<void>;nextUpdate(owner:number):Promise<Update|null>;markDone(owner:number,id:number):Promise<void>;
 lock(owner:number,token:string):Promise<boolean>;unlock(owner:number,token:string):Promise<void>;
}
export class Store implements StorePort {
 private redis:Redis;private prefix:string;
 constructor(){const c=config();this.redis=new Redis({url:c.UPSTASH_REDIS_REST_URL,token:c.UPSTASH_REDIS_REST_TOKEN});this.prefix=`channel-editor:${c.TELEGRAM_BOT_TOKEN.split(':')[0]}:`;}
 private key(s:string){return this.prefix+s;}
 async owner(user:{id:number;username?:string}){
  const c=config();if(c.OWNER_TELEGRAM_ID)return user.id===c.OWNER_TELEGRAM_ID;
  const key=this.key('owner');let id=await this.redis.get<number>(key);
  if(!id&&user.username?.toLowerCase()===c.OWNER_TELEGRAM_USERNAME?.toLowerCase()){await this.redis.set(key,user.id,{nx:true});id=await this.redis.get<number>(key);}
  return id===user.id;
 }
 async generations(owner:number){return await this.redis.get<number>(this.key(`generations:${owner}`))??0;}
 async saveGenerated(d:Draft,generation:string,unlimited:boolean){
  d.updatedAt=Date.now();
  const result=await this.redis.eval<string[],number>(`if redis.call('EXISTS',KEYS[3]) == 1 then return 1 end
if ARGV[3] == '0' and tonumber(redis.call('GET',KEYS[2]) or '0') >= tonumber(ARGV[4]) then return 0 end
redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2])
if ARGV[3] == '0' then redis.call('INCR',KEYS[2]);redis.call('SET',KEYS[3],'1') else redis.call('SET',KEYS[3],'1','EX',ARGV[2]) end
return 1`,[this.key(`draft:${d.id}`),this.key(`generations:${d.owner}`),this.key(`generation:${d.owner}:${generation}`)],[JSON.stringify(d),String(RETENTION),unlimited?'1':'0',String(FREE_GENERATIONS)]);
  if(result!==1)throw new ServiceError('FREE_LIMIT_REACHED',LIMIT_MESSAGE);
 }
 profile(owner:number){return this.redis.get<Profile>(this.key(`profile:${owner}`));}
 async saveProfile(owner:number,p:Profile){await this.redis.set(this.key(`profile:${owner}`),p,{ex:RETENTION});}
 draft(id:string){return this.redis.get<Draft>(this.key(`draft:${id}`));}
 async saveDraft(d:Draft){d.updatedAt=Date.now();await this.redis.set(this.key(`draft:${d.id}`),d,{ex:RETENTION});}
 async deleteDraft(id:string,owner:number,profile:Profile){await this.redis.multi().set(this.key(`profile:${owner}`),profile,{ex:RETENTION}).del(this.key(`draft:${id}`)).exec();}
 note(id:string){return this.redis.get<PendingNote>(this.key(`note:${id}`));}
 async saveNote(note:PendingNote){await this.redis.set(this.key(`note:${note.id}`),note,{ex:RETENTION});}
 async putUpdate(owner:number,u:Update){
  if(await this.redis.get(this.key(`done:${u.update_id}`)))return;
  await this.redis.multi().set(this.key(`update:${u.update_id}`),u,{nx:true,ex:7*24*3600}).zadd(this.key(`pending:${owner}`),{score:u.update_id,member:String(u.update_id)}).expire(this.key(`pending:${owner}`),7*24*3600).exec();
 }
 async nextUpdate(owner:number){
  for(let n=0;n<20;n++){
   const ids=await this.redis.zrange<string[]>(this.key(`pending:${owner}`),0,0);const id=ids[0];if(!id)return null;
   const [done,u]=await Promise.all([this.redis.get(this.key(`done:${id}`)),this.redis.get<Update>(this.key(`update:${id}`))]);
   if(!done&&u)return u;await this.redis.zrem(this.key(`pending:${owner}`),id);
  }return null;
 }
 async markDone(owner:number,id:number){await this.redis.multi().set(this.key(`done:${id}`),1,{ex:7*24*3600}).del(this.key(`update:${id}`)).zrem(this.key(`pending:${owner}`),String(id)).exec();}
 async lock(owner:number,token:string){return await this.redis.set(this.key(`lock:${owner}`),token,{nx:true,ex:310})==='OK';}
 async unlock(owner:number,token:string){await this.redis.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",[this.key(`lock:${owner}`)],[token]);}
}
