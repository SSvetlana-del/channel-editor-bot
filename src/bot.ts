import {BOT_NAME,welcome,FREE_GENERATIONS,LIMIT_MESSAGE} from './onboarding.js';
import {researchStatus} from './research-status.js';
import {isImageReplacementRequest,imageIdentity} from './image-request.js';
import {Inbox} from './inbox.js';
import type {TopicRouterPort} from './topic-router.js';
import {randomUUID} from 'node:crypto';
import type {StorePort} from './store.js';
import type {TelegramPort,Buttons} from './telegram.js';
import {TelegramRejected} from './telegram.js';
import type {QueuePort} from './queue.js';
import type {EditorPort} from './editor.js';
import {ServiceError} from './errors.js';
import {DEFAULT_STYLE,LEGACY_DEFAULT_STYLE,PREVIOUS_DEFAULT_STYLE,PREVIOUS_EDITORIAL_STYLE,PREVIOUS_AUTHOR_STYLE,PREVIOUS_FORMAT_STYLE,GENERAL_STYLE,type Draft,type Profile,type Update,type Work} from './types.js';
import {parseSchedule,displayTime} from './schedule.js';
import {PhotoDownloadError} from './web.js';


function button(text:string,action:string,d:Draft){return {text,callback_data:`${action}:${d.id}:${d.version}`};}
function keyboard(d:Draft):Buttons{
 if(d.state==='collecting'||d.state==='failed'||d.state==='generating')return [[button('Создать пост','build',d)],[button('Материалы','sources',d),button('Источники','research',d)],[button('Название темы','rename',d)]];
 if(d.state==='scheduled')return [[button('Отменить расписание','unschedule',d)],[button('Материалы','sources',d)]];
 if(d.state==='uncertain')return [[button('Уже опубликовано','resolved',d)],[button('Проверено: вернуть в черновики','restore',d)]];
 if(d.state==='published')return [[button('Материалы','sources',d)]];
 if(d.state!=='ready')return [];
 return [[button('Опубликовать','publish',d),button('Отложить','schedule',d)],[button('Внести правку','edit',d),button('Сократить','short',d)],[button('Заменить фото','photo',d),button('Убрать фото','nophoto',d)],[button('Материалы','sources',d),button('Источники','research',d)],[button('Формат поста','format',d),button('Название темы','rename',d)]];
}
function link(d:Draft){return d.channel?.username&&d.messageId?`\nhttps://t.me/${d.channel.username}/${d.messageId}`:'';}
export class Bot {
 private inbox?:Inbox;
 constructor(private store:StorePort,private telegram:TelegramPort,private queue:QueuePort,private editor:EditorPort,router?:TopicRouterPort){if(router)this.inbox=new Inbox(store,telegram,router);}
 private async say(owner:number,text:string,buttons?:Buttons){await this.telegram.text(owner,text,buttons);}
 async process(work:Work){
  const original=work.type==='publish'?await this.store.draft(work.id):null;
  const owner=work.type==='drain'?work.owner:original?.owner;if(!owner)return;
  const token=randomUUID();if(!await this.store.lock(owner,token))throw Error('Owner busy');
  try{
   if(work.type==='publish'){
    const draft=await this.store.draft(work.id);
    if(!draft||draft.version!==work.version||draft.scheduleToken!==work.token||!['scheduled','publishing'].includes(draft.state))return;
    if(draft.state==='scheduled'&&(draft.publishAt??Infinity)>Date.now()+1000)throw Error('Schedule not due');
    await this.publish(draft);return;
   }
   for(let n=0;n<4;n++){
    const update=await this.store.nextUpdate(owner);if(!update)break;
    const expensive=await this.handle(owner,update);await this.store.markDone(owner,update.update_id);if(expensive)break;
   }
   // This durable owner queue preserves message order even when QStash deliveries race.
   if(await this.store.nextUpdate(owner))await this.queue.enqueue({type:'drain',owner,nonce:randomUUID()});
  }finally{await this.store.unlock(owner,token);}
 }
 private async newDraft(owner:number,p:Profile,id:string){
  const existing=await this.store.draft(id);
  if(existing){p.active=id;if(!p.drafts.includes(id))p.drafts.unshift(id);await this.store.saveProfile(owner,p);return existing;}
  if(p.drafts.length>=40){await this.say(owner,'Сохранено 40 черновиков. Удалите ненужный: /delete ID. ID указан в списке /drafts.');return null;}
  const d:Draft={id,owner,createdAt:Date.now(),updatedAt:Date.now(),version:1,state:'collecting',items:[]};
  await this.store.saveDraft(d);p.active=id;p.drafts.unshift(id);delete p.input;await this.store.saveProfile(owner,p);return d;
 }
 private async show(d:Draft){
  if(d.state==='publishing'){d.state='uncertain';await this.store.saveDraft(d);}
  if(d.state==='published'){await this.say(d.owner,'Опубликовано.'+link(d),keyboard(d));return;}
  if(d.state==='uncertain'){await this.say(d.owner,'Telegram не подтвердил отправку полностью. В канале мог появиться пост или только фотография. Проверьте канал перед возвратом черновика — повторная отправка может создать дубликат.',keyboard(d));return;}
  if(d.state==='generating'){await this.say(d.owner,'Предыдущая сборка не завершилась. Материалы сохранены; можно собрать пост заново.',keyboard(d));return;}
  if(!d.text){await this.say(d.owner,`${d.title??`Черновик ${d.id}`}: материалов ${d.items.length}/8. Можно добавить ещё или создать пост.`,keyboard(d));return;}
  await this.telegram.preview(d.owner,d.text,d.photo,keyboard(d));
  if(d.state==='scheduled')await this.say(d.owner,'Запланировано: '+displayTime(d.publishAt!));
 }
 private async handle(owner:number,u:Update):Promise<boolean>{
  const actor=u.callback_query?.from??u.message?.from,chat=u.callback_query?.message?.chat??u.message?.chat;
  if(actor?.id!==owner||chat?.type!=='private'||chat.id!==owner)return false;
  const unlimited=await this.store.owner(actor);
  const p=await this.store.profile(owner)??{drafts:[],style:unlimited?DEFAULT_STYLE:GENERAL_STYLE};
  if([LEGACY_DEFAULT_STYLE,PREVIOUS_DEFAULT_STYLE,PREVIOUS_EDITORIAL_STYLE,PREVIOUS_AUTHOR_STYLE,PREVIOUS_FORMAT_STYLE].includes(p.style)){p.style=unlimited?DEFAULT_STYLE:GENERAL_STYLE;await this.store.saveProfile(owner,p);}
  if(p.handledInputs?.includes(u.update_id))return false;
  const handled=()=>{p.handledInputs=[...(p.handledInputs??[]),u.update_id].slice(-64);};
  if(u.callback_query){
   try{await this.telegram.callback(u.callback_query.id);}catch{}
   if(this.inbox&&await this.inbox.callback(owner,p,u))return false;
   const page=/^draftpage:(\d{1,3})$/.exec(u.callback_query.data??'');if(page){await this.listDrafts(owner,p,Number(page[1]));return false;}
   const match=/^([a-z]+):(d\d+):(\d+)$/.exec(u.callback_query.data??'');if(!match)return false;
   const [,action,id,v]=match;const d=await this.store.draft(id!);
   if(!d||d.owner!==owner||!p.drafts.includes(d.id)){await this.say(owner,'Черновик недоступен. Откройте /drafts.');return false;}
   if(action==='open'){p.active=d.id;p.topicFocus=d.id;delete p.input;await this.store.saveProfile(owner,p);await this.show(d);return false;}
   if(d.version!==Number(v)&&action!=='sources'&&action!=='research'&&!(action==='build'&&['collecting','failed','generating'].includes(d.state))){await this.say(owner,'Эта кнопка относится к старой версии. Откройте актуальный черновик в /drafts.');return false;}
   if(['build','author','news','guide','experience','short','retryresearch'].includes(action!)&&!unlimited&&await this.store.generations(owner)>=FREE_GENERATIONS){await this.say(owner,LIMIT_MESSAGE);return false;}
   p.active=d.id;delete p.input;await this.store.saveProfile(owner,p);
   if(d.state==='publishing'){await this.show(d);return false;}
   if(action==='research'){
    const sources=d.research?.sources??[];await this.say(owner,sources.length?'Прочитанные источники:\n\n'+sources.map((s,n)=>`${n+1}. ${s.title.slice(0,160)}${s.publishedAt?' · '+s.publishedAt.slice(0,10):' · дата публикации не указана'}\n${s.url.slice(0,450)}`).join('\n\n'):'Прочитанных внешних источников пока нет.\n\n'+researchStatus(d.research),['collecting','failed','ready'].includes(d.state)&&d.postFormat?[[button('Повторить поиск источников','retryresearch',d)]]:undefined);return false;
   }
   if(action==='retryresearch'&&d.postFormat&&['collecting','failed','ready'].includes(d.state)){delete d.research;await this.store.saveDraft(d);await this.build(d,p);return true;}
   if(action==='format'&&['collecting','failed','ready','generating'].includes(d.state)){await this.chooseFormat(d);return false;}
   if(['author','news'].includes(action!)&&['collecting','failed','ready','generating'].includes(d.state)){
    if(!d.items.length){await this.say(owner,'Сначала добавьте материал.');return false;}
    const next=action as 'author'|'news';if(d.text&&(d.postFormat??'author')!==next){d.previousPostFormat??=d.postFormat??'author';d.state='collecting';}if(d.postFormat!==next){delete d.endingPreference;delete d.research;}d.postFormat=next;await this.store.saveDraft(d);
    if(next==='author'&&!d.angle&&d.items.map(i=>i.text).join(' ').length<220){await this.say(owner,'Что хотите раскрыть в авторском посте?',[[button('Подход и последовательность действий','guide',d)],[button('Мой личный опыт','experience',d)],[button('Мысль или наблюдение','opinion',d)]]);return false;}
    await this.build(d,p);return true;
   }
   if(['guide','experience','opinion'].includes(action!)&&d.postFormat==='author'&&['collecting','failed','ready','generating'].includes(d.state)){
    if(action==='experience'){p.input={kind:'brief',draft:d.id,version:d.version};await this.store.saveProfile(owner,p);await this.say(owner,'Коротко расскажите: что вы сделали, какие решения приняли и что получилось. Это поможет сохранить ваш опыт без выдуманных деталей. /cancel — отмена.');return false;}
    d.angle=action==='guide'?'Практический подход и последовательность действий; не утверждать, что автор уже выполнила эти шаги.':'Моя мысль или наблюдение по теме, без выдуманного опыта.';await this.store.saveDraft(d);await this.build(d,p);return true;
   }
   if(action==='sources'){
    await this.say(owner,`Материалы ${d.id}:\n`+(d.items.map((i,n)=>`${n+1}. ${i.text.slice(0,220)||'[Фото]'}${i.origin?'\n'+i.origin:''}`).join('\n\n')||'Пока пусто.')+'\n\n/remove НОМЕР — убрать материал до сборки.'+(d.photo?.credit?'\n\nИсточник фото (для справки):\n'+d.photo.credit:''));return false;
   }
   if(action==='restore'&&d.state==='uncertain'){d.state='ready';d.version++;delete d.scheduleToken;delete d.publishAt;await this.store.saveDraft(d);await this.show(d);return false;}
   if(action==='resolved'&&d.state==='uncertain'){d.state='published';d.version++;await this.store.saveDraft(d);await this.say(owner,'Отмечено как опубликованное. Повторной отправки не будет.');return false;}
   if(action==='unschedule'&&d.state==='scheduled'){d.state='ready';d.version++;delete d.scheduleToken;delete d.publishAt;await this.store.saveDraft(d);await this.say(owner,'Отложенная публикация отменена.');await this.show(d);return false;}
   if(action==='build'&&['collecting','failed','generating'].includes(d.state)){await this.chooseFormat(d);return false;}
   if(d.state!=='ready'){await this.say(owner,'Действие недоступно в текущем состоянии черновика. Откройте /drafts.');return false;}
   if(action==='short'){await this.build(d,p,'Сократи текст примерно на треть, сохрани смысл, факты и оговорки.');return true;}
   if(action==='autoimage'){await this.replacePhoto(d,u.update_id);return true;}
   if(action==='photo'){p.input={kind:'photo',draft:d.id,version:d.version};await this.store.saveProfile(owner,p);await this.say(owner,'Пришлите своё фото или нажмите кнопку, чтобы найти другое готовое изображение. Текст останется прежним. /cancel — отмена.',[[button('Найти другое изображение','autoimage',d)]]);return false;}
   if(action==='edit'){p.input={kind:'edit',draft:d.id,version:d.version};await this.store.saveProfile(owner,p);await this.say(owner,'Напишите, что изменить в тексте. /cancel — отмена.');return false;}
   if(action==='nophoto'){delete d.photo;d.suppressPhoto=true;d.version++;await this.store.saveDraft(d);await this.show(d);return false;}
   if(action==='publish'||action==='schedule'){
    if(!p.channel){await this.say(owner,'Сначала подключите канал: /channel @username.');return false;}
    d.channel={...p.channel};await this.store.saveDraft(d);
    if(action==='schedule'){p.input={kind:'schedule',draft:d.id,version:d.version};await this.store.saveProfile(owner,p);await this.say(owner,`Канал: ${d.channel.title}. Введите дату по Москве: ГГГГ-ММ-ДД ЧЧ:ММ. Можно запланировать на ближайшие семь дней. /cancel — отмена.`);}
    else await this.say(owner,`Опубликовать эту версию в канале «${d.channel.title}»?`,[[button('Да, опубликовать','send',d)]]);
    return false;
   }
   if(action==='send'){
    if(!d.channel||p.channel?.id!==d.channel.id){await this.say(owner,'Канал изменился. Нажмите «Опубликовать» заново.');return false;}
    await this.publish(d);return true;
   }
   return false;
  }
  const m=u.message;if(!m)return false;let text=(m.text??m.caption??'').trim();
  const hidden=[...(m.entities??[]),...(m.caption_entities??[])].filter(e=>e.type==='text_link'&&e.url?.startsWith('https://')).map(e=>e.url!);
  if(hidden.length)text+='\n'+[...new Set(hidden)].slice(0,3).join('\n');
  if(text==='/start'||text==='/help'){if(unlimited&&p.brandVersion!==BOT_NAME&&this.telegram.presentation)try{await this.telegram.presentation();p.brandVersion=BOT_NAME;await this.store.saveProfile(owner,p);}catch{}await this.say(owner,welcome(unlimited));return false;}
  if(text==='/cancel'){delete p.input;await this.store.saveProfile(owner,p);await this.say(owner,'Ввод отменён. Материалы сохранены.');return false;}
  if(text==='/debug'){
   const d=p.active?await this.store.draft(p.active):null;
   if(!d||d.owner!==owner||!p.drafts.includes(d.id)){await this.say(owner,'Сначала добавьте материал и соберите пост.');return false;}
   const info=d.errorDiagnostics;
   await this.say(owner,[`Черновик: ${d.id}`,`Состояние: ${d.state}`,`Код: ${d.error??'ошибки нет'}`,...(info?[`Этап: ${info.task}`,`Причина: ${info.reason}`,...info.issues.map(i=>`${i.path||'(корень)'}: ${i.code}`),...(info.factIssues??[]).map(s=>'Проверка отметила: '+s)]:[]),researchStatus(d.research)].join('\n'));return false;
  }
  if(text==='/drafts'){await this.listDrafts(owner,p);return false;}
  if(text==='/inbox'&&this.inbox){await this.inbox.list(owner,p);return false;}
  if(text==='/new'){if(this.inbox){await this.inbox.startTopic(owner,p);return false;}const d=await this.newDraft(owner,p,`d${u.update_id}`);if(d)await this.say(owner,'Новый черновик. Пришлите текст, пересланные сообщения или фото с пояснением.',keyboard(d));return false;}
  if(text.startsWith('/channel ')){
   try{const channel=await this.telegram.channel(text.slice(9).trim(),owner);p.channel=channel;await this.store.saveProfile(owner,p);await this.say(owner,`Подключён канал «${channel.title}». Перед каждой публикацией я запрошу подтверждение.`);}
   catch{await this.say(owner,'Не удалось подключить канал. Проверьте @username или ID, свои права администратора и право бота публиковать сообщения.');}return false;
  }
  if(text==='/style'){p.input={kind:'style'};await this.store.saveProfile(owner,p);await this.say(owner,'Текущий стиль:\n'+p.style+'\n\nОтправьте описание желаемого стиля или пример вашего поста, до 2000 символов. /cancel — отмена.');return false;}
  if(text.startsWith('/delete ')){
   const id=text.slice(8).trim(),d=await this.store.draft(id);
   if(!d||d.owner!==owner||!p.drafts.includes(id)){await this.say(owner,'Черновик не найден.');return false;}
   if(['publishing','uncertain'].includes(d.state)){await this.say(owner,'Сначала уточните результат отправки в /drafts.');return false;}
   // Removing from the owner index also invalidates delayed jobs and old buttons.
   p.drafts=p.drafts.filter(s=>s!==id);if(p.active===id)delete p.active;delete p.input;await this.store.deleteDraft(id,owner,p);await this.say(owner,'Черновик удалён. Его отложенная публикация отменена.');return false;
  }
  if(p.input?.kind==='style'){
   if(!text||text.length>2000){await this.say(owner,'Нужно текстовое описание до 2000 символов.');return false;}
   p.style=text;delete p.input;handled();await this.store.saveProfile(owner,p);await this.say(owner,'Стиль сохранён. Он будет использован при следующей сборке или правке.');return false;
  }
  if(this.inbox&&p.input?.kind==='topic'){await this.inbox.topicInput(owner,p,u,text);return false;}
  if(p.input?.kind==='brief'){
   const input=p.input,d=await this.store.draft(input.draft!);
   if(!d||d.owner!==owner||!p.drafts.includes(d.id)||d.version!==input.version||!['collecting','failed','ready'].includes(d.state)){delete p.input;await this.store.saveProfile(owner,p);await this.say(owner,'Черновик изменился. Откройте /drafts.');return false;}
   if(!text||text.length>2000){await this.say(owner,'Пришлите пояснение текстом до 2000 символов.');return false;}
   d.angle=text;await this.store.saveDraft(d);delete p.input;handled();await this.store.saveProfile(owner,p);await this.build(d,p);return true;
  }
  if(p.input?.kind==='photo'){
   const input=p.input,d=await this.store.draft(input.draft!);
   if(!d||d.owner!==owner||!p.drafts.includes(d.id)||d.state!=='ready'||(d.version!==input.version&&d.lastInput!==u.update_id)){delete p.input;await this.store.saveProfile(owner,p);await this.say(owner,'Версия изменилась. Откройте /drafts.');return false;}
   if(isImageReplacementRequest(text)){await this.replacePhoto(d,u.update_id,text);delete p.input;handled();await this.store.saveProfile(owner,p);return true;}
   const photo=m.photo?.at(-1)?.file_id;if(!photo){await this.say(owner,'Ожидаю фото. /cancel — отмена.');return false;}
   if(d.lastInput!==u.update_id){if(d.photo)d.imageHistory=[...(d.imageHistory??[]),d.photo.value].slice(-30);d.photo={value:photo};d.suppressPhoto=false;d.version++;d.lastInput=u.update_id;await this.store.saveDraft(d);}
   delete p.input;handled();await this.store.saveProfile(owner,p);await this.show(d);return false;
  }
  if(p.input?.kind==='schedule'||p.input?.kind==='edit'){
   const input=p.input,d=await this.store.draft(input.draft!);
   if(input.kind==='schedule'&&d?.state==='scheduled'&&d.owner===owner&&d.version===input.version&&d.scheduleToken===`schedule-${u.update_id}`&&p.drafts.includes(d.id)){
    await this.queue.enqueue({type:'publish',id:d.id,version:d.version,token:d.scheduleToken},d.publishAt);
    delete p.input;handled();await this.store.saveProfile(owner,p);await this.say(owner,'Расписание сохранено: '+displayTime(d.publishAt!),keyboard(d));return false;
   }
   if(!d||d.owner!==owner||!p.drafts.includes(d.id)||d.version!==input.version||d.state!=='ready'){delete p.input;await this.store.saveProfile(owner,p);await this.say(owner,'Версия черновика изменилась. Откройте /drafts.');return false;}
   if(input.kind==='schedule'){
    let when:number;try{when=parseSchedule(text);}catch(e){await this.say(owner,(e as Error).message);return false;}
    if(d.channel?.id!==p.channel?.id){await this.say(owner,'Канал изменился. Отмените ввод и выберите расписание заново.');return false;}
    d.state='scheduled';d.publishAt=when;d.scheduleToken=`schedule-${u.update_id}`;
    await this.store.saveDraft(d);
    // Persist the token first; replay of this input below can safely restore the queue.
    await this.queue.enqueue({type:'publish',id:d.id,version:d.version,token:d.scheduleToken},when);
    delete p.input;handled();await this.store.saveProfile(owner,p);await this.say(owner,`Публикация в «${d.channel!.title}» запланирована: ${displayTime(when)}.`,keyboard(d));return false;
   }
   if(!text||text.length>2000){await this.say(owner,'Опишите правку текстом, до 2000 символов.');return false;}
   if(isImageReplacementRequest(text))await this.replacePhoto(d,u.update_id,text);else await this.build(d,p,text);delete p.input;handled();await this.store.saveProfile(owner,p);return true;
  }
  if(m.voice){await this.say(owner,'Голосовые пока не поддерживаются. Пришлите текст или пересланное сообщение.');return false;}
  let d=p.active?await this.store.draft(p.active):null;
  if(text.startsWith('/remove ')){
   if(!d||!['collecting','failed'].includes(d.state)){await this.say(owner,'Убирать исходные материалы можно до сборки поста. Создайте /new для новой версии.');return false;}
   const n=Number(text.slice(8));if(!Number.isInteger(n)||n<1||n>d.items.length){await this.say(owner,'Номер материала указан неверно.');return false;}
   if(d.lastInput!==u.update_id){d.items.splice(n-1,1);d.version++;d.lastInput=u.update_id;await this.store.saveDraft(d);}await this.show(d);return false;
  }
  if(text.startsWith('/')){await this.say(owner,'Неизвестная команда. /help — список действий.');return false;}
  const photo=m.photo?.at(-1)?.file_id;if(!text&&!photo){await this.say(owner,'Пришлите текст или фото с подписью.');return false;}
  if(text.length>3000){await this.say(owner,'Для одного материала доступно 3000 символов. Разделите его на несколько сообщений.');return false;}
  const origin=m.forward_origin?.type==='channel'&&m.forward_origin.chat?.username&&m.forward_origin.message_id?`https://t.me/${m.forward_origin.chat.username}/${m.forward_origin.message_id}`:undefined;
  if(this.inbox){if(!unlimited&&await this.store.generations(owner)>=FREE_GENERATIONS){await this.say(owner,LIMIT_MESSAGE);return false;}await this.inbox.receive(owner,p,{id:u.update_id,text,photo,origin});return true;}
  if(d?.state==='ready'&&photo){
   if(d.lastInput!==u.update_id){if(d.photo)d.imageHistory=[...(d.imageHistory??[]),d.photo.value].slice(-30);d.photo={value:photo};d.suppressPhoto=false;d.version++;d.lastInput=u.update_id;await this.store.saveDraft(d);}await this.say(owner,'Фото заменено. Текст сохранён.');await this.show(d);return false;
  }
  if(!d||!['collecting','failed'].includes(d.state))d=await this.newDraft(owner,p,`d${u.update_id}`);
  if(!d)return false;
  if(!d.items.some(i=>i.id===u.update_id)){
   if(d.items.length>=8||d.items.reduce((sum,i)=>sum+i.text.length,0)+text.length>18000){await this.say(owner,'Лимит черновика: восемь материалов и 18 000 символов. Соберите этот пост или создайте /new.');return false;}
   const origin=m.forward_origin?.type==='channel'&&m.forward_origin.chat?.username&&m.forward_origin.message_id?`https://t.me/${m.forward_origin.chat.username}/${m.forward_origin.message_id}`:undefined;
   d.items.push({id:u.update_id,text,photo,origin});d.state='collecting';d.version++;await this.store.saveDraft(d);
  }
  await this.say(owner,`Материал добавлен: ${d.items.length}/8. Пришлите ещё или соберите пост.`,keyboard(d));return false;
 }
 private async listDrafts(owner:number,p:Profile,page=0){
  const drafts=(await Promise.all(p.drafts.slice(page,page+8).map(id=>this.store.draft(id)))).filter((d):d is Draft=>Boolean(d&&d.owner===owner));
  const labels:Record<Draft['state'],string>={collecting:'материалы',generating:'собирается',ready:'готов',scheduled:'запланирован',publishing:'отправляется',published:'опубликован',uncertain:'проверить отправку',failed:'нужна повторная сборка'};
  const buttons:Buttons=drafts.map(d=>[button(`${d.title??d.id} · ${labels[d.state]} · ${d.items.length}/8`,'open',d)]);
  if(page>0)buttons.push([{text:'Назад',callback_data:`draftpage:${Math.max(0,page-8)}`}]);if(page+8<p.drafts.length)buttons.push([{text:'Другие темы',callback_data:`draftpage:${page+8}`}]);
  if(this.inbox)buttons.push([{text:'Заметки без подтверждения',callback_data:'inboxpage:0'}]);
  await this.say(owner,drafts.length?'Темы и черновики. ID для удаления: '+drafts.map(d=>`${d.title??'Черновик'} — ${d.id}`).join('; '):'Черновиков пока нет. Пришлите материал.',buttons);
 }
 private async replacePhoto(d:Draft,event:number,request=''){
  if(d.lastInput===event)return;
  await this.say(d.owner,'Ищу другое изображение. Текст поста сохраняется…');
  let photo;try{photo=await this.editor.replacePhoto?.(d,request);}catch{}
  d.lastInput=event;
  if(photo&&[...(d.imageHistory??[]),...(d.photo?[d.photo.value]:[])].some(old=>imageIdentity(old)===imageIdentity(photo!.value)))photo=undefined;
  if(!photo){await this.store.saveDraft(d);await this.say(d.owner,'Не удалось найти другое подходящее изображение. Текущее фото сохранено; можно загрузить своё через «Заменить фото».',keyboard(d));return;}
  if(d.photo)d.imageHistory=[...(d.imageHistory??[]),d.photo.value].slice(-30);
  d.photo=photo;d.suppressPhoto=false;d.version++;await this.store.saveDraft(d);await this.show(d);
 }
 private async chooseFormat(d:Draft){
  if(!d.items.length){await this.say(d.owner,'Сначала добавьте материал.');return;}
  await this.say(d.owner,'В каком формате подготовить пост?',[[button('Авторский пост от первого лица','author',d)],[button('Новостная заметка','news',d)]]);
 }
 private async build(d:Draft,p:Profile,revision?:string){
  if(!d.items.length){await this.say(d.owner,'Сначала добавьте материал.');return;}
  const unlimited=await this.store.owner({id:d.owner});
  if(!unlimited&&await this.store.generations(d.owner)>=FREE_GENERATIONS){await this.say(d.owner,LIMIT_MESSAGE);return;}
  d.ownerPersona=unlimited;
  d.state='generating';await this.store.saveDraft(d);await this.say(d.owner,revision?'Редактирую пост и проверяю факты…':'Ищу дополнительную информацию, читаю источники и готовлю пост…');
  try{
   const result=await this.editor.build(d,p.style,revision);
   const next:Draft={...d,text:result.text,photo:result.photo,items:result.items,research:result.research??d.research,endingPreference:result.endingPreference??d.endingPreference,state:'ready',version:d.version+1};
   delete next.previousPostFormat;delete next.error;delete next.errorDiagnostics;delete next.scheduleToken;delete next.publishAt;
   await this.store.saveGenerated(next,`${d.id}-${next.version}`,unlimited);Object.assign(d,next);await this.show(d);
   if(!unlimited){const remaining=Math.max(0,FREE_GENERATIONS-await this.store.generations(d.owner));await this.say(d.owner,remaining?`Осталось бесплатных генераций: ${remaining}.`:'Обе бесплатные генерации использованы. Этот пост можно опубликовать; черновики сохранены.');}
   if(result.notes.length)await this.say(d.owner,result.notes.slice(0,4).join('\n'));
  }catch(e){
   const saved=await this.store.draft(d.id);
   if(saved?.owner===d.owner&&saved.state==='ready'&&saved.version>d.version&&saved.text){await this.show(saved);return;}
   // A revision failure preserves the last usable text and photograph.
   if(d.previousPostFormat){d.postFormat=d.previousPostFormat;delete d.previousPostFormat;}
   d.state=d.text?'ready':'failed';d.error=e instanceof ServiceError?e.code:'EDITOR_FAILED';if(e instanceof ServiceError&&e.research)d.research=e.research;if(e instanceof ServiceError&&e.diagnostics)d.errorDiagnostics=e.diagnostics;else delete d.errorDiagnostics;await this.store.saveDraft(d);
   await this.say(d.owner,(e instanceof ServiceError?e.hint:'Не удалось подготовить текст. Исходные материалы сохранены. Попробуйте собрать пост позже.')+`\nКод: ${d.error}`,keyboard(d));
  }
 }
 private async publish(d:Draft){
  const p=await this.store.profile(d.owner);
  if(!p?.drafts.includes(d.id))return;
  if(d.state==='published')return;
  if(d.state==='publishing'){
   d.state='uncertain';await this.store.saveDraft(d);await this.show(d);return;
  }
  if(!d.channel||!d.text)return;
  try{await this.telegram.channel(String(d.channel.id),d.owner);}catch{
   d.state='ready';d.version++;delete d.scheduleToken;delete d.publishAt;await this.store.saveDraft(d);await this.say(d.owner,'Публикация остановлена: не удалось подтвердить доступ к каналу. Черновик сохранён.',keyboard(d));return;
  }
  d.state='publishing';await this.store.saveDraft(d);
  try{
   d.messageId=await this.telegram.publish(d.channel.id,d.text,d.photo);
  }catch(e){
   d.state=e instanceof TelegramRejected||e instanceof PhotoDownloadError?'ready':'uncertain';d.version++;
   if(d.state==='ready'){delete d.scheduleToken;delete d.publishAt;}
   await this.store.saveDraft(d);
   if(d.state==='uncertain')await this.show(d);else await this.say(d.owner,e instanceof PhotoDownloadError?'Не удалось загрузить иллюстрацию. Пришлите своё фото или нажмите «Убрать фото», затем подтвердите публикацию.':'Telegram отклонил публикацию. Проверьте права бота и канал; затем подтвердите отправку заново.',keyboard(d));return;
  }
  // Keep the sending checkpoint until the receipt is durably saved.
  d.state='published';d.version++;await this.store.saveDraft(d);await this.say(d.owner,'Опубликовано.'+link(d));
 }
}
