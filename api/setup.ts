import type {VercelRequest,VercelResponse} from '../src/vercel-http.js';
import {config} from '../src/config.js';
import {constantEqual} from '../src/http.js';
import {Telegram,TelegramRejected,TelegramUnavailable} from '../src/telegram.js';
import {ConfigurationError} from '../src/errors.js';
import {restURLHints,type RestURLProblem} from '../src/config-input.js';
export default async function handler(req:VercelRequest,res:VercelResponse){
 if(req.method!=='POST')return res.status(405).end();
 try{
  const secret=process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if(!secret)return res.status(503).json({code:'SETUP_SECRET_MISSING',error:'В Vercel не задана TELEGRAM_WEBHOOK_SECRET. Добавьте её для Production и выполните Redeploy.'});
  const provided=req.headers['x-setup-secret'];
  if(!constantEqual(typeof provided==='string'?provided.trim():provided,secret))return res.status(401).json({code:'SETUP_SECRET_INVALID',error:'Неверный секрет настройки. Введите значение TELEGRAM_WEBHOOK_SECRET из нового проекта Vercel.'});
  const c=config();
  const username=await new Telegram(c.TELEGRAM_BOT_TOKEN).configure(c.APP_URL,c.TELEGRAM_WEBHOOK_SECRET);
  return res.status(200).json({ok:true,username});
 }catch(e){
  if(e instanceof ConfigurationError){
   const hints:Record<string,string>={APP_URL:'Укажите https://channel-editor-bot.vercel.app без /api/webhook.',TELEGRAM_WEBHOOK_SECRET:'Нужны 32–256 символов: латинские буквы, цифры, _ или -.',TELEGRAM_BOT_TOKEN:'Нужен токен нового бота из BotFather, без слова bot и без URL.',OWNER_TELEGRAM_USERNAME:'Укажите Sveta_akina или задайте числовой OWNER_TELEGRAM_ID.',UPSTASH_REDIS_REST_URL:'Скопируйте HTTPS REST URL из Upstash Redis.'};
   return res.status(503).json({code:'CONFIG_INVALID',fields:e.fields,error:'Не заполнены или неверно заданы переменные Production: '+e.fields.join(', ')+'.\n'+e.fields.map(k=>k==='UPSTASH_REDIS_REST_URL'&&e.problems[k]?restURLHints[e.problems[k] as RestURLProblem]??hints[k]:hints[k]??`Проверьте ${k}.`).join('\n')+'\nПосле сохранения выполните Redeploy.'});
  }
  if(e instanceof TelegramRejected){
   const hint=e.status===401||e.status===404?'Telegram не принял TELEGRAM_BOT_TOKEN. Скопируйте токен нового бота из BotFather в Production и выполните Redeploy.':e.operation==='setWebhook'?'Telegram отклонил адрес webhook. Проверьте APP_URL: нужен основной HTTPS-адрес проекта без /api/webhook.':e.status===429?'Telegram временно ограничил запросы. Повторите подключение через минуту.':'Telegram отклонил настройку. Проверьте токен нового бота и повторите подключение.';
   return res.status(503).json({code:`TELEGRAM_${e.operation.toUpperCase()}_${e.status??'REJECTED'}`,error:hint});
  }
  if(e instanceof TelegramUnavailable)return res.status(503).json({code:`TELEGRAM_${e.operation.toUpperCase()}_${e.reason.toUpperCase()}`,error:e.reason==='timeout'?'Telegram не ответил вовремя. Повторите подключение через минуту.':'Не удалось получить ответ Telegram. Повторите подключение; при повторении пришлите код ошибки.'});
  return res.status(503).json({code:'SETUP_FAILED',error:'Не удалось завершить подключение. Пришлите этот код ошибки; токен и секрет отправлять не нужно.'});
 }
}
