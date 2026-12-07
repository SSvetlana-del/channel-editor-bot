import {BOT_NAME,BOT_DESCRIPTION,BOT_SHORT_DESCRIPTION} from './onboarding.js';
import {fetch,EnvHttpProxyAgent,FormData} from 'undici';
import type {Channel,Photo} from './types.js';
import {postEntities} from './post-format.js';
import {downloadPhoto} from './web.js';
import {attributionRequired} from './photo-policy.js';
const dispatcher=process.env.HTTPS_PROXY||process.env.HTTP_PROXY?new EnvHttpProxyAgent():undefined;
export type Buttons={text:string;callback_data:string}[][];
export class TelegramRejected extends Error {constructor(public operation='unknown',public status?:number){super('Telegram rejected operation');}}
export class TelegramUnavailable extends Error {constructor(public operation:string,public reason:'timeout'|'network'|'invalid_response'|'partial'){super('Telegram connection failed');}}
export interface TelegramPort {
 presentation?():Promise<void>;
 text(chat:number,text:string,buttons?:Buttons,boldHeading?:boolean):Promise<number>;preview(chat:number,text:string,photo:Photo|undefined,buttons:Buttons):Promise<void>;
 publish(channel:number,text:string,photo?:Photo):Promise<number>;channel(target:string,owner:number):Promise<Channel>;
 callback(id:string):Promise<void>;
}
export class Telegram implements TelegramPort {
 constructor(private token:string){}
 private async call<T>(method:string,data:unknown):Promise<T>{
  let response;
  try{response=await fetch(`https://api.telegram.org/bot${this.token}/${method}`,{method:'POST',headers:data instanceof FormData?undefined:{'Content-Type':'application/json'},body:data instanceof FormData?data:JSON.stringify(data),signal:AbortSignal.timeout(15000),dispatcher});}
  catch(e){throw new TelegramUnavailable(method,e instanceof Error&&['TimeoutError','AbortError'].includes(e.name)?'timeout':'network');}
  let result:{ok?:boolean;result:T;error_code?:number};
  try{result=await response.json() as typeof result;}catch{throw new TelegramUnavailable(method,'invalid_response');}
  if(!result||typeof result.ok!=='boolean')throw new TelegramUnavailable(method,'invalid_response');
  if(!result.ok)throw new TelegramRejected(method,typeof result.error_code==='number'?result.error_code:response.status);
  return result.result;
 }
 async text(chat:number,text:string,buttons?:Buttons,boldHeading=false){const m=await this.call<{message_id:number}>('sendMessage',{chat_id:chat,text,...(boldHeading?{entities:postEntities(text)}:{}),reply_markup:buttons?{inline_keyboard:buttons}:undefined,link_preview_options:{is_disabled:true}});return m.message_id;}
 private async photo(chat:number,text:string,photo:Photo,buttons?:Buttons){
  const body={chat_id:chat,photo:photo.value,caption:caption(text,photo),caption_entities:postEntities(text),reply_markup:buttons?{inline_keyboard:buttons}:undefined};
  if(!photo.value.startsWith('https://'))return this.call<{message_id:number}>('sendPhoto',body);
  const file=await downloadPhoto(photo.value),form=new FormData();form.set('chat_id',String(chat));form.set('caption',body.caption);form.set('caption_entities',JSON.stringify(body.caption_entities));if(body.reply_markup)form.set('reply_markup',JSON.stringify(body.reply_markup));form.set('photo',new Blob([Uint8Array.from(file.bytes).buffer],{type:file.contentType}),file.contentType==='image/png'?'illustration.png':'illustration.jpg');
  return this.call<{message_id:number}>('sendPhoto',form);
 }
 async preview(chat:number,text:string,photo:Photo|undefined,buttons:Buttons){
  if(photo&&text.length+(attributionRequired(photo)?(photo.credit?.length??0)+2:0)<=1024)await this.photo(chat,text,photo,buttons);
  else {if(photo)await this.photo(chat,'',photo);await this.text(chat,text,buttons,true);}
 }
 async publish(channel:number,text:string,photo?:Photo){
  if(photo&&text.length+(attributionRequired(photo)?(photo.credit?.length??0)+2:0)>1024){
   await this.photo(channel,'',photo);
   // A photograph has already reached the channel: any later failure is partial delivery.
   try{return await this.text(channel,text,undefined,true);}catch{throw new TelegramUnavailable('sendMessage','partial');}
  }
  const result=photo?await this.photo(channel,text,photo):await this.call<{message_id:number}>('sendMessage',{chat_id:channel,text,entities:postEntities(text),link_preview_options:{is_disabled:true}});return result.message_id;
 }
 async channel(target:string,owner:number){
  if(!/^@[A-Za-z][A-Za-z0-9_]{4,31}$|^-100\d{5,}$/.test(target))throw new Error('Нужен @username канала или его числовой ID.');
  const chat=await this.call<{id:number;type:string;title:string;username?:string}>('getChat',{chat_id:target});
  if(chat.type!=='channel')throw new Error('Подключить можно Telegram-канал.');
  const me=await this.call<{id:number}>('getMe',{});
  const [author,bot]=await Promise.all([this.call<{status:string;can_post_messages?:boolean}>('getChatMember',{chat_id:chat.id,user_id:owner}),this.call<{status:string;can_post_messages?:boolean}>('getChatMember',{chat_id:chat.id,user_id:me.id})]);
  if(author.status!=='creator'&&!(author.status==='administrator'&&author.can_post_messages===true))throw new Error('Подключить канал может его владелец или администратор с правом публикации сообщений.');
  if(bot.status!=='administrator'||!bot.can_post_messages)throw new Error('Добавьте бота администратором канала с правом публикации сообщений.');
  return {id:chat.id,title:chat.title,username:chat.username};
 }
 async callback(id:string){await this.call('answerCallbackQuery',{callback_query_id:id});}
 async presentation(){
  await this.call('setMyName',{name:BOT_NAME});
  await this.call('setMyDescription',{description:BOT_DESCRIPTION});
  await this.call('setMyShortDescription',{short_description:BOT_SHORT_DESCRIPTION});
 }
 async configure(appUrl:string,secret:string){
  const me=await this.call<{username:string}>('getMe',{});
  await this.call('setMyCommands',{commands:[{command:'new',description:'Новая тема'},{command:'drafts',description:'Темы и черновики'},{command:'inbox',description:'Заметки без подтверждения'},{command:'channel',description:'Подключить канал'},{command:'style',description:'Стиль публикаций'},{command:'cancel',description:'Отменить ввод'},{command:'help',description:'Как пользоваться'}]});
  await this.call('setWebhook',{url:`${appUrl.replace(/\/$/,'')}/api/webhook`,secret_token:secret,allowed_updates:['message','callback_query'],max_connections:1,drop_pending_updates:false});
  return me.username;
 }
}
export function caption(text:string,photo:Photo){const value=text+(attributionRequired(photo)?`\n\n${photo.credit}`:'');if(value.length>1024)throw new Error('Подпись к фото длиннее 1024 символов.');return value;}
