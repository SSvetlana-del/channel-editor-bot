import type {VercelRequest,VercelResponse} from '@vercel/node';
import {config} from '../src/config.js';
import {constantEqual} from '../src/http.js';
import {Telegram} from '../src/telegram.js';
export default async function handler(req:VercelRequest,res:VercelResponse){
 if(req.method!=='POST')return res.status(405).end();
 try{
  const c=config();if(!constantEqual(req.headers['x-setup-secret'],c.TELEGRAM_WEBHOOK_SECRET))return res.status(401).json({error:'Неверный секрет настройки.'});
  const username=await new Telegram(c.TELEGRAM_BOT_TOKEN).configure(c.APP_URL,c.TELEGRAM_WEBHOOK_SECRET);
  return res.status(200).json({ok:true,username});
 }catch{return res.status(503).json({error:'Не удалось подключить бота. Проверьте переменные Vercel и токен Telegram, затем выполните Redeploy.'});}
}
