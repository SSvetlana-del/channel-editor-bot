import type {VercelRequest,VercelResponse} from '../src/vercel-http.js';
import {Receiver} from '@upstash/qstash';
import {config as appConfig} from '../src/config.js';
import {rawBody} from '../src/http.js';
import {workSchema} from '../src/input.js';
import {runtime} from '../src/runtime.js';
export const config={api:{bodyParser:false}};
export default async function handler(req:VercelRequest,res:VercelResponse){
 if(req.method!=='POST')return res.status(405).end();
 try{
  const signature=req.headers['upstash-signature'];if(typeof signature!=='string')return res.status(401).end();
  const c=appConfig(),body=await rawBody(req);
  let valid=false;try{valid=await new Receiver({currentSigningKey:c.QSTASH_CURRENT_SIGNING_KEY,nextSigningKey:c.QSTASH_NEXT_SIGNING_KEY}).verify({body,signature,url:`${c.APP_URL.replace(/\/$/,'')}/api/worker`});}catch{}
  if(!valid)return res.status(401).end();const data=workSchema.safeParse(JSON.parse(body));if(!data.success)return res.status(400).end();
  await runtime().bot.process(data.data);return res.status(200).json({ok:true});
 }catch{console.error('Worker temporary failure');return res.status(503).json({error:'Temporary failure'});}
}
