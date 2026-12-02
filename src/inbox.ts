import type {StorePort} from './store.js';
import type {TelegramPort,Buttons} from './telegram.js';
import type {TopicRouterPort} from './topic-router.js';
import {topicTitle} from './topic-router.js';
import {ServiceError} from './errors.js';
import type {Draft,PendingNote,Profile,SourceItem,TopicCandidate,Update} from './types.js';
const editable=(d:Draft)=>['collecting','failed','ready'].includes(d.state);
const group=(id:string)=>'g'+id.slice(1);
export class Inbox {
 constructor(private store:StorePort,private telegram:TelegramPort,private router:TopicRouterPort){}
 private async notes(owner:number,p:Profile){
  const ids=p.pendingNotes??[],records=await Promise.all(ids.map(id=>this.store.note(id)));
  const notes=records.filter((n):n is PendingNote=>Boolean(n&&n.owner===owner&&n.state==='pending'&&n.item));
  if(notes.length!==ids.length){p.pendingNotes=notes.map(n=>n.id);await this.store.saveProfile(owner,p);}return notes;
 }
 private async drafts(owner:number,p:Profile){const all=await Promise.all(p.drafts.map(id=>this.store.draft(id)));return all.filter((d):d is Draft=>Boolean(d&&d.owner===owner));}
 private async candidates(owner:number,p:Profile,exclude?:string){
  const map=new Map<string,TopicCandidate>();
  for(const d of await this.drafts(owner,p))if(editable(d))map.set(d.id,{id:d.id,title:d.title??topicTitle(d.items[0]?.text??''),sample:d.items.map(i=>i.text).join('\n').slice(0,500)});
  const notes=(await this.notes(owner,p)).filter(n=>n.id!==exclude);
  for(const n of notes.slice(0,30)){
   const target=n.suggestion?.target??group(n.id),id=p.groupDrafts?.[target]??target;
   if(id.startsWith('d')&&!map.has(id))continue;
   const previous=map.get(id);map.set(id,{id,title:previous?.title??n.suggestion?.title??topicTitle(n.item!.text),sample:((previous?.sample??'')+'\n'+n.item!.text).slice(0,700)});
  }
  const latest=notes[0]?.suggestion?.target,focus=p.topicFocus?(p.groupDrafts?.[p.topicFocus]??p.topicFocus):undefined;
  const recent=focus&&map.has(focus)?focus:latest?(p.groupDrafts?.[latest]??latest):p.lastCollected??p.active;
  return {list:[...map.values()],recent};
 }
 private async card(owner:number,p:Profile,n:PendingNote){
  if(n.state!=='pending'||!n.item){await this.telegram.text(owner,'Эта заметка уже обработана. /drafts — темы и черновики.');return;}
  const buttons:Buttons=[];
  if(n.suggestion)buttons.push([{text:`Добавить в «${n.suggestion.title.slice(0,42)}»`,callback_data:`route:${n.id}:${n.suggestion.target}`}]);
  buttons.push([{text:'Выбрать другую тему',callback_data:`pick:${n.id}:0`}],[{text:'Создать новую тему',callback_data:`newtopic:${n.id}`},{text:'Удалить заметку',callback_data:`dropnote:${n.id}`}]);
  const target=n.suggestion?.target,id=target?(p.groupDrafts?.[target]??target):undefined;
  const existing=id&&p.drafts.includes(id)?await this.store.draft(id):null;
  const count=existing&&existing.owner===owner?` В черновике уже материалов: ${existing.items.length}/8.`:'';
  await this.telegram.text(owner,`Заметка сохранена:\n${n.item.text.slice(0,180)||'[Фото без подписи]'}\n\n`+(n.suggestion?`Предлагаю тему «${n.suggestion.title}».${count}`:'Не удалось уверенно выбрать тему.')+' До подтверждения она не попадёт в материалы поста.',buttons);
 }
 async receive(owner:number,p:Profile,item:SourceItem){
  const id=`n${item.id}`;let note=await this.store.note(id);
  if(note&&note.owner!==owner)return;
  if(note&&note.state!=='pending'){await this.telegram.text(owner,'Заметка уже сохранена в черновике. /drafts — открыть темы.');return;}
  if(!note){note={id,owner,state:'pending',item};await this.store.saveNote(note);}
  if(!p.pendingNotes?.includes(id)){p.pendingNotes=[id,...(p.pendingNotes??[])];await this.store.saveProfile(owner,p);}
  if(!note.suggestion&&!note.routingError){
   await this.telegram.text(owner,'Заметка сохранена. Подбираю подходящую тему…');
   try{
    const {list,recent}=await this.candidates(owner,p,id),result=await this.router.route(note.item!,list,recent);
    if(result.target!=='new'&&!list.some(c=>c.id===result.target))throw Error('Unknown topic');
    note.item=result.item??note.item;
    note.suggestion={target:result.target==='new'?group(id):result.target,title:result.target==='new'?result.title:list.find(c=>c.id===result.target)!.title};
   }catch(e){note.routingError=e instanceof ServiceError?e.code:'TOPIC_ROUTE_FAILED';}
   await this.store.saveNote(note);
  }
  if(note.suggestion){p.topicFocus=note.suggestion.target;await this.store.saveProfile(owner,p);}
  await this.card(owner,p,note);
 }
 async list(owner:number,p:Profile,page=0){
  const notes=await this.notes(owner,p),slice=notes.slice(page,page+8),buttons:Buttons=slice.map(n=>[{text:(n.item!.text||'Фото').replace(/\s+/g,' ').slice(0,55),callback_data:`peek:${n.id}`}]);
  if(page>0)buttons.push([{text:'Назад',callback_data:`inboxpage:${Math.max(0,page-8)}`}]);if(page+8<notes.length)buttons.push([{text:'Следующие заметки',callback_data:`inboxpage:${page+8}`}]);
  await this.telegram.text(owner,notes.length?`Заметок без подтверждения: ${notes.length}. Откройте заметку и выберите тему.`:'Все заметки распределены. Пришлите новый материал или откройте /drafts.',buttons);
 }
 private async picker(owner:number,p:Profile,n:PendingNote,page:number){
  const {list}=await this.candidates(owner,p,n.id),slice=list.slice(page,page+8),buttons:Buttons=slice.map(c=>[{text:c.title.slice(0,55),callback_data:`route:${n.id}:${c.id}`}]);
  if(page>0)buttons.push([{text:'Назад',callback_data:`pick:${n.id}:${Math.max(0,page-8)}`}]);if(page+8<list.length)buttons.push([{text:'Другие темы',callback_data:`pick:${n.id}:${page+8}`}]);
  buttons.push([{text:'Создать новую тему',callback_data:`newtopic:${n.id}`}]);await this.telegram.text(owner,'К какой теме добавить эту заметку?',buttons);
 }
 private async assign(owner:number,p:Profile,note:PendingNote,target:string,event:number,title?:string,forceNew=false){
  const latest=await this.store.note(note.id);if(!latest||latest.owner!==owner)return false;
  if(latest.state!=='pending'||!latest.item){await this.telegram.text(owner,'Заметка уже распределена. Повторно добавлять её не буду.');return true;}note=latest;
  const virtual=target.startsWith('g'),mapped=virtual?p.groupDrafts?.[target]:target;
  if(mapped&&!p.drafts.includes(mapped)&&!forceNew){await this.telegram.text(owner,'Эта тема удалена. Заметка сохранена: выберите другую тему или создайте новую.');await this.picker(owner,p,note,0);return false;}
  let d=mapped&&!forceNew?await this.store.draft(mapped):null;
  if(d&&(d.owner!==owner||!editable(d))){await this.telegram.text(owner,'Этот пост уже запланирован, опубликован или отправляется. Выберите другой черновик.');await this.picker(owner,p,note,0);return false;}
  if(!d){
   if(!virtual){await this.telegram.text(owner,'Тема больше недоступна. Заметка сохранена.');return false;}
   if(p.drafts.length>=40){await this.telegram.text(owner,'Сохранено 40 черновиков. Удалите ненужный через /delete, затем распределите заметку в /inbox.');return false;}
   d=await this.store.draft(`d${event}`)??{id:`d${event}`,owner,title:title??note.suggestion?.title??topicTitle(note.item!.text),createdAt:Date.now(),updatedAt:Date.now(),version:1,state:'collecting',items:[]};
   if(d.owner!==owner)return false;
  }
  if(!d.items.some(i=>i.id===note.item!.id)){
   if(d.items.length>=8||d.items.reduce((sum,i)=>sum+i.text.length,0)+note.item!.text.length>18000){await this.telegram.text(owner,'В этой теме уже восемь материалов или достигнут лимит текста. Заметка сохранена: выберите новый черновик.');await this.picker(owner,p,note,0);return false;}
   d.items.push(note.item!);d.items.sort((a,b)=>a.id-b.id);d.version++;d.state='collecting';delete d.text;delete d.research;delete d.error;delete d.errorDiagnostics;
  }
  if(!d.title)d.title=title??note.suggestion?.title??topicTitle(d.items[0]?.text??'');
  await this.store.saveDraft(d);
  p.drafts=[d.id,...p.drafts.filter(id=>id!==d!.id)];p.pendingNotes=(p.pendingNotes??[]).filter(id=>id!==note.id);p.lastCollected=d.id;if(!p.active)p.active=d.id;
  if(!p.topicFocus||p.topicFocus===target||target!==note.suggestion?.target||forceNew)p.topicFocus=d.id;
  if(virtual){p.groupDrafts={...p.groupDrafts,[target]:d.id};}if(p.input?.note===note.id)delete p.input;
  await this.store.saveProfile(owner,p);
  // Keep only a receipt; the source lives in the chosen draft, not a second copy.
  await this.store.saveNote({id:note.id,owner,state:'assigned',assignedDraft:d.id});
  await this.telegram.text(owner,`Заметка добавлена в «${d.title}». Подтверждено материалов: ${d.items.length}/8.`,[[{text:'Открыть тему',callback_data:`open:${d.id}:${d.version}`}],[{text:'Создать пост',callback_data:`build:${d.id}:${d.version}`}]]);return true;
 }
 async callback(owner:number,p:Profile,u:Update){
  const data=u.callback_query?.data??'';const page=/^inboxpage:(\d{1,5})$/.exec(data);if(page){await this.list(owner,p,Number(page[1]));return true;}
  const rename=/^rename:(d\d+):(\d+)$/.exec(data);
  if(rename){const d=await this.store.draft(rename[1]!);if(d&&d.owner===owner&&p.drafts.includes(d.id)&&editable(d)){p.input={kind:'topic',draft:d.id,version:d.version};await this.store.saveProfile(owner,p);await this.telegram.text(owner,'Напишите новое название темы, от 2 до 65 символов. Текст поста останется прежним. /cancel — отмена.');}return true;}
  const m=/^(route|pick|peek|newtopic|dropnote):(n\d+)(?::([dg]\d+|\d{1,5}))?$/.exec(data);if(!m)return false;
  const note=await this.store.note(m[2]!);if(!note||note.owner!==owner){await this.telegram.text(owner,'Заметка недоступна. Откройте /inbox.');return true;}
  if(note.state!=='pending'){await this.telegram.text(owner,'Заметка уже обработана. /drafts — темы и черновики.');return true;}
  if(m[1]==='route'&&m[3]&&/^[dg]\d+$/.test(m[3]))await this.assign(owner,p,note,m[3],u.update_id);
  else if(m[1]==='pick')await this.picker(owner,p,note,Number(m[3]??0));
  else if(m[1]==='newtopic'){p.input={kind:'topic',note:note.id};await this.store.saveProfile(owner,p);await this.telegram.text(owner,'Как назовём новую тему? Пришлите короткое название, до 65 символов. Заметка сохранена. /cancel — отмена.');}
  else if(m[1]==='dropnote'){await this.store.saveNote({id:note.id,owner,state:'discarded'});p.pendingNotes=(p.pendingNotes??[]).filter(id=>id!==note.id);if(p.input?.note===note.id)delete p.input;await this.store.saveProfile(owner,p);await this.telegram.text(owner,'Заметка удалена из входящих.');}
  else await this.card(owner,p,note);return true;
 }
 async startTopic(owner:number,p:Profile){p.input={kind:'topic'};await this.store.saveProfile(owner,p);await this.telegram.text(owner,'Напишите название новой темы, от 2 до 65 символов. После этого можно присылать заметки. /cancel — отмена.');}
 async topicInput(owner:number,p:Profile,u:Update,text:string){
  if(p.input?.kind!=='topic')return false;const input=p.input,title=text.trim();
  if(title.length<2||title.length>65||/[\r\n]/.test(title)){await this.telegram.text(owner,'Нужно название одной строкой, от 2 до 65 символов. /cancel — отмена.');return true;}
  if(input.note){
   const note=await this.store.note(input.note);if(!note||note.owner!==owner){delete p.input;await this.store.saveProfile(owner,p);return true;}
   if(!await this.assign(owner,p,note,group(note.id),u.update_id,title,true))return true;
  }else if(input.draft){
   const d=await this.store.draft(input.draft);if(!d||d.owner!==owner||!p.drafts.includes(d.id)||!editable(d)){delete p.input;await this.store.saveProfile(owner,p);return true;}
   d.title=title;await this.store.saveDraft(d);await this.telegram.text(owner,`Название темы: «${title}».`);
  }else{
   if(p.drafts.length>=40){await this.telegram.text(owner,'Сначала удалите ненужный черновик: достигнут лимит 40.');return true;}
   const id=`d${u.update_id}`;let d=await this.store.draft(id);if(!d){d={id,owner,title,createdAt:Date.now(),updatedAt:Date.now(),version:1,state:'collecting',items:[]};await this.store.saveDraft(d);}p.active=id;p.lastCollected=id;p.topicFocus=id;if(!p.drafts.includes(id))p.drafts.unshift(id);
   await this.telegram.text(owner,`Тема «${title}» создана. Пришлите первую заметку.`);
  }
  delete p.input;p.handledInputs=[...(p.handledInputs??[]),u.update_id].slice(-64);await this.store.saveProfile(owner,p);return true;
 }
}
