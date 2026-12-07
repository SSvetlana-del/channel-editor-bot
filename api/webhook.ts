import type {VercelRequest,VercelResponse} from '../src/vercel-http.js';
import {config} from '../src/config.js';
import {constantEqual,rawBody} from '../src/http.js';
import {updateSchema} from '../src/input.js';
import {runtime} from '../src/runtime.js';
export default async function handler(req:VercelRequest,res:VercelResponse){
 if(req.method!=='POST')return res.status(405).end();
 try{
  if(!constantEqual(req.headers['x-telegram-bot-api-secret-token'],config().TELEGRAM_WEBHOOK_SECRET))return res.status(401).end();
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body??JSON.parse(await rawBody(req));const result=updateSchema.safeParse(body);
  if(!result.success)return res.status(200).json({ignored:true});
  const u=result.data,user=u.callback_query?.from??u.message?.from,chat=u.callback_query?.message?.chat??u.message?.chat;
  if(!user||chat?.type!=='private'||chat.id!==user.id)return res.status(200).json({ignored:true});
  const rt=runtime();await rt.store.owner(user); // Pin the verified unlimited owner; other private users get demo access.
  if(u.callback_query){try{await rt.telegram.callback(u.callback_query.id);}catch{}}
  await rt.store.putUpdate(user.id,u);await rt.queue.enqueue({type:'drain',owner:user.id,nonce:`tg-${u.update_id}`});
  return res.status(200).json({ok:true});
 }catch{console.error('Webhook temporary failure');return res.status(503).json({error:'Temporary failure'});}
}
