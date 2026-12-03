import {it,expect,vi} from 'vitest';
import {Bot} from '../src/bot.js';
import {TopicRouter} from '../src/topic-router.js';
import {TelegramRejected,TelegramUnavailable} from '../src/telegram.js';
import {ServiceError} from '../src/errors.js';
import {DEFAULT_STYLE,LEGACY_DEFAULT_STYLE,PREVIOUS_DEFAULT_STYLE,PREVIOUS_EDITORIAL_STYLE,PREVIOUS_FORMAT_STYLE,type Photo,type PendingNote,type Draft,type Profile,type Update,type Work} from '../src/types.js';
import {PhotoDownloadError} from '../src/web.js';
import type {StorePort} from '../src/store.js';
class MemoryStore implements StorePort {
 counts=new Map<number,number>();receipts=new Set<string>();failGenerationReceipt=false;
 async generations(owner:number){return this.counts.get(owner)??0;}
 async saveGenerated(d:Draft,generation:string,unlimited:boolean){
  const key=d.owner+':'+generation;if(this.receipts.has(key))return;
  if(!unlimited&&await this.generations(d.owner)>=2)throw new ServiceError('FREE_LIMIT_REACHED','Лимит использован');
  await this.saveDraft(d);this.receipts.add(key);if(!unlimited)this.counts.set(d.owner,await this.generations(d.owner)+1);
  if(this.failGenerationReceipt){this.failGenerationReceipt=false;throw Error('Lost quota receipt');}
 }

 notes=new Map<string,PendingNote>();
 async note(id:string){return structuredClone(this.notes.get(id)??null);}
 async saveNote(n:PendingNote){this.notes.set(n.id,structuredClone(n));}
 profiles=new Map<number,Profile>();drafts=new Map<string,Draft>();pending=new Map<number,Update[]>();locks=new Set<number>();finished=new Set<number>();failPublished=false;
 async owner(u:{id:number;username?:string}){return u.id===1;}
 async profile(id:number){return structuredClone(this.profiles.get(id)??null);}
 async saveProfile(id:number,p:Profile){this.profiles.set(id,structuredClone(p));}
 async draft(id:string){return structuredClone(this.drafts.get(id)??null);}
 async saveDraft(d:Draft){if(d.state==='published'&&this.failPublished){this.failPublished=false;throw Error('Redis outage');}this.drafts.set(d.id,structuredClone(d));}
 async deleteDraft(id:string,owner:number,p:Profile){this.profiles.set(owner,structuredClone(p));this.drafts.delete(id);}
 async putUpdate(owner:number,u:Update){if(this.finished.has(u.update_id))return;const list=this.pending.get(owner)??[];if(!list.some(i=>i.update_id===u.update_id))list.push(u);list.sort((a,b)=>a.update_id-b.update_id);this.pending.set(owner,list);}
 async nextUpdate(owner:number){return this.pending.get(owner)?.[0]??null;}
 async markDone(owner:number,id:number){this.finished.add(id);this.pending.set(owner,(this.pending.get(owner)??[]).filter(u=>u.update_id!==id));}
 async lock(owner:number,_token:string){if(this.locks.has(owner))return false;this.locks.add(owner);return true;}
 async unlock(owner:number,_token:string){this.locks.delete(owner);}
}
function fixture(router?:import('../src/topic-router.js').TopicRouterPort,userId=1){
 const store=new MemoryStore(),queue={enqueue:vi.fn(async(_work:Work,_when?:number)=>{})};
 const telegram={text:vi.fn(async(_id:number,_text:string,_buttons?:unknown)=>1),preview:vi.fn(async()=>{}),callback:vi.fn(async()=>{}),channel:vi.fn(async()=>({id:-1001234567,title:'Канал продакта',username:'product_channel'})),publish:vi.fn(async()=>77)};
 const editor={replacePhoto:vi.fn(async(_d:Draft,_request?:string):Promise<Photo|undefined>=>({value:'new-photo'})),build:vi.fn(async(d:Draft,_style:string,_revision?:string)=>({text:'Готовый пост о продуктовом решении с практическим выводом для читателя.',items:d.items,photo:d.photo,notes:[]}))};
 const bot=new Bot(store,telegram,queue,editor,router);let sequence=1;
 const message=(text:string,extra:Record<string,unknown>={}):Update=>({update_id:sequence++,message:{message_id:1,chat:{id:userId,type:'private'},from:{id:userId},text,...extra}});
 const click=(action:string,d:Draft):Update=>({update_id:sequence++,callback_query:{id:'callback',from:{id:userId},data:`${action}:${d.id}:${d.version}`,message:{message_id:2,chat:{id:userId,type:'private'}}}});
 async function send(u:Update){await store.putUpdate(userId,u);await bot.process({type:'drain',owner:userId,nonce:`test-${u.update_id}`});}
 async function active(){return (await store.draft((await store.profile(userId))!.active!))!;}
 async function build(d:Draft){await send(click('build',d));const current=(await store.draft(d.id))!;await send(click('author',current));const after=(await store.draft(d.id))!;if(after.state!=='ready'&&!after.error)await send(click('guide',after));return store.draft(d.id);}
 async function ready(){await send(message('Почему команда выбирает метрику до запуска эксперимента.'));await build(await active());return active();}
 async function connect(){await send(message('/channel @product_channel'));}
 return {store,queue,telegram,editor,bot,message,click,send,active,ready,connect,build};
}
it('collects multiple forwarded materials before calling the editor and never publishes a preview',async()=>{
 const f=fixture();await f.send(f.message('Первое наблюдение о проблеме пользователей.',{forward_origin:{type:'channel',chat:{id:-1001234567,username:'source_channel'},message_id:44}}));await f.send(f.message('Второй вывод для будущего поста.'));
 expect(f.editor.build).not.toHaveBeenCalled();expect((await f.active()).items).toHaveLength(2);expect((await f.active()).items[0]?.origin).toBe('https://t.me/source_channel/44');
 await f.build(await f.active());expect(f.editor.build).toHaveBeenCalledWith(expect.anything(),DEFAULT_STYLE,undefined);expect(f.telegram.preview).toHaveBeenCalledTimes(1);expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('deduplicates retried Telegram updates and processes queued materials by update ID',async()=>{
 const f=fixture();const first=f.message('Материал номер один о продукте.'),second=f.message('Материал номер два о пользователях.');
 await f.store.putUpdate(1,second);await f.store.putUpdate(1,first);await f.bot.process({type:'drain',owner:1,nonce:'out-of-order'});await f.send(first);
 expect((await f.active()).items.map(i=>i.text)).toEqual([first.message!.text,second.message!.text]);
});
it('requires a connected channel and a separate publication confirmation',async()=>{
 const f=fixture();let d=await f.ready();await f.send(f.click('publish',d));expect(f.telegram.publish).not.toHaveBeenCalled();await f.connect();await f.send(f.click('publish',await f.active()));
 expect(f.telegram.publish).not.toHaveBeenCalled();d=await f.active();await f.send(f.click('send',d));await f.send(f.click('send',d));
 expect(f.telegram.publish).toHaveBeenCalledTimes(1);expect((await f.active()).state).toBe('published');
});
it('rejects stale buttons after a revision',async()=>{
 const f=fixture();const old=await f.ready();await f.send(f.click('short',old));await f.send(f.click('publish',old));expect(f.telegram.publish).not.toHaveBeenCalled();expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('старой версии');
});
it('keeps the previous usable post after a failed revision',async()=>{
 const f=fixture();const d=await f.ready();f.editor.build.mockRejectedValueOnce(new ServiceError('POST_UNGROUNDED','Нет подтверждения.'));await f.send(f.click('edit',d));await f.send(f.message('Добавь неподтверждённую цифру.'));
 expect((await f.active()).text).toBe(d.text);expect((await f.active()).state).toBe('ready');expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('does not retry ambiguous Telegram publication and offers explicit recovery',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('publish',await f.active()));f.telegram.publish.mockRejectedValueOnce(new Error('Lost response'));
 const send=f.click('send',await f.active());await f.send(send);await f.send(send);
 expect((await f.active()).state).toBe('uncertain');expect(f.telegram.publish).toHaveBeenCalledTimes(1);
 await f.send(f.click('resolved',await f.active()));expect((await f.active()).state).toBe('published');expect(f.telegram.publish).toHaveBeenCalledTimes(1);
});
it('recovers a lost Redis receipt without sending the post twice',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('publish',await f.active()));f.store.failPublished=true;
 const send=f.click('send',await f.active());await expect(f.send(send)).rejects.toThrow('Redis outage');expect((await f.active()).state).toBe('publishing');
 await f.bot.process({type:'drain',owner:1,nonce:'retry'});expect((await f.active()).state).toBe('uncertain');expect(f.telegram.publish).toHaveBeenCalledTimes(1);
});
it('returns explicitly rejected publications to ready state for a fresh confirmation',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('publish',await f.active()));f.telegram.publish.mockRejectedValueOnce(new TelegramRejected());await f.send(f.click('send',await f.active()));expect((await f.active()).state).toBe('ready');
});
it('stops publication when channel rights are lost',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('publish',await f.active()));f.telegram.channel.mockRejectedValueOnce(Error('No rights'));await f.send(f.click('send',await f.active()));expect(f.telegram.publish).not.toHaveBeenCalled();expect((await f.active()).state).toBe('ready');
});
it('cancels scheduled work by version and token even when the old QStash delivery arrives',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('schedule',await f.active()));
 const tomorrow=new Date(Date.now()+24*3600000+3*3600000).toISOString().slice(0,16).replace('T',' ');await f.send(f.message(tomorrow));const d=await f.active();expect(d.state).toBe('scheduled');
 const work:Work={type:'publish',id:d.id,version:d.version,token:d.scheduleToken!};await f.send(f.click('unschedule',d));await f.bot.process(work);expect(f.telegram.publish).not.toHaveBeenCalled();expect((await f.active()).state).toBe('ready');
});
it('restores scheduling after the queue fails between persisting the token and enqueueing',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('schedule',await f.active()));
 f.queue.enqueue.mockRejectedValueOnce(Error('Queue unavailable'));const tomorrow=new Date(Date.now()+24*3600000+3*3600000).toISOString().slice(0,16).replace('T',' ');
 await expect(f.send(f.message(tomorrow))).rejects.toThrow('Queue unavailable');expect((await f.active()).state).toBe('scheduled');
 await f.bot.process({type:'drain',owner:1,nonce:'retry'});expect((await f.store.profile(1))?.input).toBeUndefined();expect(f.queue.enqueue).toHaveBeenLastCalledWith(expect.objectContaining({type:'publish',token:expect.any(String)}),expect.any(Number));
});
it('does not run scheduled work early and publishes a due job only once',async()=>{
 const f=fixture();const d=await f.ready();await f.connect();d.channel={id:-1001234567,title:'Канал'};d.state='scheduled';d.publishAt=Date.now()+60000;d.scheduleToken='schedule-123';await f.store.saveDraft(d);
 const work:Work={type:'publish',id:d.id,version:d.version,token:d.scheduleToken};await expect(f.bot.process(work)).rejects.toThrow('not due');
 d.publishAt=Date.now()-1000;await f.store.saveDraft(d);await f.bot.process(work);await f.bot.process(work);expect(f.telegram.publish).toHaveBeenCalledTimes(1);
});
it('deleting a draft prevents old delayed jobs from publishing and removes its source data',async()=>{
 const f=fixture();const d=await f.ready();d.state='scheduled';d.scheduleToken='schedule-123';d.publishAt=Date.now()-1;await f.store.saveDraft(d);
 await f.send(f.message('/delete '+d.id));await f.bot.process({type:'publish',id:d.id,version:d.version,token:d.scheduleToken});expect(await f.store.draft(d.id)).toBeNull();expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('preserves manually replaced photos and clears suppression before a text revision',async()=>{
 const f=fixture();await f.ready();await f.send(f.click('nophoto',await f.active()));expect((await f.active()).suppressPhoto).toBe(true);
 await f.send(f.message('',{photo:[{file_id:'new-photo',width:100,height:100}]}));expect((await f.active()).photo?.value).toBe('new-photo');expect((await f.active()).suppressPhoto).toBe(false);
});
it('uses user style settings on the next build',async()=>{
 const f=fixture();await f.send(f.message('/style'));await f.send(f.message('Коротко, с примерами из B2B.'));await f.ready();expect(f.editor.build.mock.calls[0]?.[1]).toBe('Коротко, с примерами из B2B.');
});
it('does not let a queued foreign actor modify the owner profile or draft',async()=>{
 const f=fixture();const u=f.message('/style');u.message!.from={id:2};await f.send(u);expect(await f.store.profile(1)).toBeNull();expect(f.telegram.text).not.toHaveBeenCalled();
});
it('refuses updates in groups and refuses forged draft references',async()=>{
 const f=fixture();const u=f.message('Материал в группе');u.message!.chat.type='group';await f.send(u);expect(await f.store.profile(1)).toBeNull();
 await f.send({update_id:99,callback_query:{id:'q',from:{id:1},data:'send:d999:1',message:{message_id:1,chat:{id:1,type:'private'}}}});expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('queues continuation after a bounded drain so pending updates do not get stranded',async()=>{
 const f=fixture();for(let n=0;n<6;n++)await f.store.putUpdate(1,f.message('Материал номер '+n));await f.bot.process({type:'drain',owner:1,nonce:'first'});expect((await f.active()).items).toHaveLength(4);expect(f.queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({type:'drain',owner:1}));
});
it('keeps embedded text-link URLs as sources',async()=>{
 const f=fixture();await f.send(f.message('Полезная статья',{entities:[{type:'text_link',url:'https://example.org/article'}]}));expect((await f.active()).items[0]?.text).toContain('https://example.org/article');
});
it('does not reinterpret a retried style reply as a new source after acknowledgement failure',async()=>{
 const f=fixture();await f.send(f.message('/style'));f.telegram.text.mockRejectedValueOnce(Error('Lost acknowledgement'));await expect(f.send(f.message('Пиши коротко, с понятными примерами.'))).rejects.toThrow('Lost acknowledgement');
 await f.bot.process({type:'drain',owner:1,nonce:'retry-style'});expect((await f.store.profile(1))?.style).toBe('Пиши коротко, с понятными примерами.');expect((await f.store.profile(1))?.drafts).toEqual([]);
});
it('recovers a failed drain continuation without duplicating already saved materials',async()=>{
 const f=fixture();for(let n=0;n<6;n++)await f.store.putUpdate(1,f.message('Материал номер '+n));f.queue.enqueue.mockRejectedValueOnce(Error('Queue down'));await expect(f.bot.process({type:'drain',owner:1,nonce:'first'})).rejects.toThrow('Queue down');
 await f.bot.process({type:'drain',owner:1,nonce:'retry'});expect((await f.active()).items).toHaveLength(6);
});

it('lets a collection button assemble all subsequently added materials without weakening publication version checks',async()=>{
 const f=fixture();await f.send(f.message('Первое наблюдение о продукте.'));const first=await f.active();await f.send(f.message('Второе наблюдение о пользователях.'));await f.build(first);expect(f.editor.build).toHaveBeenCalledTimes(1);expect(f.editor.build.mock.calls[0]?.[0].items).toHaveLength(2);expect((await f.active()).state).toBe('ready');
});
it('keeps safe model diagnostics with the failed draft and exposes them only through the owner flow',async()=>{
 const f=fixture();await f.send(f.message('Исходное наблюдение о важности исследований.'));f.editor.build.mockRejectedValueOnce(new ServiceError('GIGA_INVALID_JSON_FACT_CHECK','Не удалось проверить утверждения.',{task:'fact_check',reason:'schema',issues:[{path:'grounded',code:'invalid_type'}]}));
 await f.build(await f.active());await f.send(f.message('/debug'));expect((await f.active()).items).toHaveLength(1);expect((await f.active()).errorDiagnostics?.task).toBe('fact_check');expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('grounded: invalid_type');expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('migrates only the previous default style and keeps user-authored styles intact',async()=>{
 const f=fixture();await f.store.saveProfile(1,{style:LEGACY_DEFAULT_STYLE,drafts:[]});await f.ready();expect((await f.store.profile(1))?.style).toBe(DEFAULT_STYLE);expect(DEFAULT_STYLE).toContain('Канал Светланы');
});
it('treats an image download failure before Telegram submission as unsent rather than ambiguous',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('publish',await f.active()));f.telegram.publish.mockRejectedValueOnce(new PhotoDownloadError());await f.send(f.click('send',await f.active()));expect((await f.active()).state).toBe('ready');expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('Не удалось загрузить иллюстрацию');
});
it('updates the previous two-emoji default style for an existing owner',async()=>{
 const f=fixture();await f.store.saveProfile(1,{style:PREVIOUS_DEFAULT_STYLE,drafts:[]});await f.ready();expect((await f.store.profile(1))?.style).toBe(DEFAULT_STYLE);
});
it('migrates the currently saved generic editorial style to the personal product-manager voice',async()=>{
 const f=fixture();await f.store.saveProfile(1,{style:PREVIOUS_EDITORIAL_STYLE,drafts:[]});await f.ready();expect((await f.store.profile(1))?.style).toBe(DEFAULT_STYLE);expect(DEFAULT_STYLE).toContain('первого лица');
});

function topicFixture(actualRouter?:import('../src/topic-router.js').TopicRouterPort){
 const router={route:vi.fn(async(item:import('../src/types.js').SourceItem,candidates:import('../src/types.js').TopicCandidate[])=>{
  const title=/работ|безработиц/.test(item.text)?'Поиск работы':'Сайт-портфолио';
  return {target:candidates.find(c=>c.title===title)?.id??'new',title,item};
 })};
 const f=fixture(actualRouter??router);
 const action=(data:string)=>{const u=f.message('');delete u.message;u.callback_query={id:'topic',from:{id:1},data,message:{message_id:1,chat:{id:1,type:'private'}}};return u;};
 async function confirm(id:string){const n=(await f.store.note(id))!;await f.send(action(`route:${id}:${n.suggestion!.target}`));}
 return {...f,router,action,confirm};
}
it('keeps four unconfirmed notes outside posts and groups two independent themes after confirmation',async()=>{
 const f=topicFixture();
 for(const text of ['Сайт-портфолио с Codex','Инструменты и реализация: Gradio','Сложности поиска работы','Статистика безработицы https://example.org/stats'])await f.send(f.message(text));
 expect((await f.store.profile(1))!.drafts).toEqual([]);expect(f.editor.build).not.toHaveBeenCalled();
 expect((await f.store.note('n2'))!.suggestion!.target).toBe('g1');expect((await f.store.note('n4'))!.suggestion!.target).toBe('g3');
 // Confirm out of order: virtual themes must still merge into the same two real drafts.
 for(const id of ['n2','n4','n1','n3'])await f.confirm(id);
 const p=(await f.store.profile(1))!;expect(p.drafts).toHaveLength(2);expect(p.pendingNotes).toEqual([]);
 const drafts=await Promise.all(p.drafts.map(id=>f.store.draft(id)));
 const portfolio=drafts.find(d=>d!.title==='Сайт-портфолио')!,jobs=drafts.find(d=>d!.title==='Поиск работы')!;
 expect(portfolio.items.map(i=>i.id)).toEqual([1,2]);expect(jobs.items.map(i=>i.id)).toEqual([3,4]);
 await f.build(portfolio);expect(f.editor.build.mock.calls[0]![0].items).toEqual(portfolio.items);
 expect(f.editor.build.mock.calls[0]![0].items.some(i=>/безработиц|работы/.test(i.text))).toBe(false);
 expect((await f.store.note('n1'))!.item).toBeUndefined();expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('saves notes when the classifier fails and permits manual named topic selection',async()=>{
 const f=topicFixture();f.router.route.mockRejectedValueOnce(Error('Giga unavailable'));
 await f.send(f.message('Моя идея для нового проекта'));expect((await f.store.note('n1'))!.item!.text).toContain('Моя идея');
 await f.send(f.action('newtopic:n1'));await f.send(f.message('Личный проект'));
 const d=await f.active();expect(d.title).toBe('Личный проект');expect(d.items).toHaveLength(1);expect((await f.store.profile(1))!.input).toBeUndefined();
});
it('does not duplicate a confirmed note when an old confirmation button is pressed again',async()=>{
 const f=topicFixture();await f.send(f.message('Сайт-портфолио'));await f.confirm('n1');await f.send(f.action('route:n1:g1'));
 expect((await f.active()).items).toHaveLength(1);expect((await f.store.profile(1))!.drafts).toHaveLength(1);
});
it('recovers an interrupted assignment after a draft write without losing or duplicating the note',async()=>{
 const f=topicFixture();await f.send(f.message('Сайт-портфолио'));const original=f.store.saveProfile.bind(f.store);let fail=true;
 vi.spyOn(f.store,'saveProfile').mockImplementation(async(id,p)=>{if(fail&&p.groupDrafts){fail=false;throw Error('Redis outage');}await original(id,p);});
 const click=f.action('route:n1:g1');await expect(f.send(click)).rejects.toThrow('Redis outage');
 await f.bot.process({type:'drain',owner:1,nonce:'retry'});expect((await f.active()).items).toHaveLength(1);expect((await f.store.note('n1'))!.state).toBe('assigned');
});
it('does not resurrect a deleted theme from old pending proposals',async()=>{
 const f=topicFixture();await f.send(f.message('Сайт-портфолио'));await f.send(f.message('Сайт-портфолио: ещё заметка'));await f.confirm('n1');
 const d=await f.active();await f.send(f.message('/delete '+d.id));await f.confirm('n2');expect((await f.store.profile(1))!.drafts).toEqual([]);expect((await f.store.note('n2'))!.state).toBe('pending');
 await f.send(f.action('newtopic:n2'));await f.send(f.message('Портфолио заново'));expect((await f.active()).id).not.toBe(d.id);
});
it('invalidates a ready post only after confirming a new source and requires explicit photo replacement',async()=>{
 const f=topicFixture();await f.send(f.message('Сайт-портфолио'));await f.confirm('n1');await f.build(await f.active());const before=await f.active();
 const photoNote=f.message('Фото для портфолио',{photo:[{file_id:'new-photo'}]});await f.send(photoNote);expect((await f.active()).version).toBe(before.version);expect((await f.active()).photo).toEqual(before.photo);
 await f.confirm('n'+photoNote.update_id);expect((await f.active()).state).toBe('collecting');expect((await f.active()).text).toBeUndefined();
 await f.build(await f.active());await f.send(f.click('photo',await f.active()));await f.send(f.message('',{photo:[{file_id:'replacement'}]}));
 expect((await f.active()).photo!.value).toBe('replacement');expect((await f.active()).state).toBe('ready');expect((await f.active()).items).toHaveLength(2);
});
it('keeps pending sources out of a scheduled post and rejects foreign note callbacks',async()=>{
 const f=topicFixture();await f.send(f.message('Сайт-портфолио'));await f.send(f.message('Сайт-портфолио: ещё'));await f.confirm('n1');const d=await f.active();d.state='scheduled';await f.store.saveDraft(d);await f.confirm('n2');
 expect((await f.store.note('n2'))!.state).toBe('pending');expect((await f.active()).items).toHaveLength(1);
 await f.store.saveNote({id:'n999',owner:2,state:'pending',item:{id:999,text:'Чужое'}});await f.send(f.action('route:n999:g999'));expect((await f.store.note('n999'))!.state).toBe('pending');
});
it('supports named topics, renaming and deleting unconfirmed notes without retaining raw content',async()=>{
 const f=topicFixture();await f.send(f.message('/new'));await f.send(f.message('Мои исследования'));const d=await f.active();expect(d.title).toBe('Мои исследования');
 await f.send(f.click('rename',d));await f.send(f.message('Исследования пользователей'));expect((await f.active()).title).toBe('Исследования пользователей');
 await f.send(f.message('Сайт-портфолио'));const n=[...f.store.notes.values()][0]!;await f.send(f.action('dropnote:'+n.id));expect((await f.store.note(n.id))!.item).toBeUndefined();expect((await f.store.profile(1))!.pendingNotes).toEqual([]);
});
it('keeps a newly named portfolio draft separate from an older draft with two materials',async()=>{
 const f=topicFixture(new TopicRouter());
 await f.send(f.message('Сайт-портфолио: старая идея'));await f.confirm('n1');
 const old=await f.active();old.items.push({id:0,text:'Второй старый материал'});await f.store.saveDraft(old);
 await f.send(f.message('/new'));const title=f.message('сайт-портфолио');await f.send(title);const fresh=await f.active();
 const first=f.message('как собрать свой сайт-портфолио с помощью Codex за 1 час');await f.send(first);const note1=(await f.store.note(`n${first.update_id}`))!;
 expect(note1.suggestion).toEqual({target:fresh.id,title:'сайт-портфолио'});await f.confirm(note1.id);
 expect((await f.store.draft(fresh.id))!.items).toHaveLength(1);expect((await f.store.draft(old.id))!.items).toHaveLength(2);
 const second=f.message('Инструменты и реализация\nGigaChat API — ответы на вопросы; Gradio — веб-чат; Render — размещение приложения.');await f.send(second);
 expect((await f.store.note(`n${second.update_id}`))!.suggestion!.target).toBe(fresh.id);await f.confirm(`n${second.update_id}`);
 expect((await f.store.draft(fresh.id))!.items.map(i=>i.id)).toEqual([first.update_id,second.update_id]);
 await f.build((await f.store.draft(fresh.id))!);expect(f.editor.build.mock.calls[0]![0].items).toHaveLength(2);
});
it('uses an explicitly opened topic rather than an older pending proposal',async()=>{
 const f=topicFixture(new TopicRouter());await f.send(f.message('/new'));await f.send(f.message('Сайт-портфолио: новый подход'));const selected=await f.active();
 const old:Draft={...selected,id:'d999',title:'Сайт-портфолио: старый подход',items:[{id:0,text:'Старый материал'}]};await f.store.saveDraft(old);
 const p=(await f.store.profile(1))!;p.drafts.push(old.id);await f.store.saveProfile(1,p);await f.send(f.click('open',old));
 const pending=f.message('Сайт-портфолио с Codex');await f.send(pending);await f.send(f.click('open',selected));
 const next=f.message('Сайт-портфолио с Codex за час');await f.send(next);expect((await f.store.note(`n${next.update_id}`))!.suggestion!.target).toBe(selected.id);
});
it('does not force a clearly different subject into the explicitly selected portfolio draft',async()=>{
 const f=topicFixture(new TopicRouter());await f.send(f.message('/new'));await f.send(f.message('Сайт-портфолио'));const source=f.message('Сложности поиска работы');await f.send(source);
 const n=(await f.store.note(`n${source.update_id}`))!;expect(n.suggestion!.target).toMatch(/^g/);expect(n.suggestion!.title).toBe('Поиск работы');expect((await f.active()).items).toHaveLength(0);
});
it('asks for a format before composing and asks one intent question for a short author idea',async()=>{
 const f=fixture();await f.send(f.message('Как собрать сайт-портфолио без программирования'));const d=await f.active();await f.send(f.click('build',d));
 expect(f.editor.build).not.toHaveBeenCalled();expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('Новостная заметка');
 await f.send(f.click('author',d));expect(f.editor.build).not.toHaveBeenCalled();expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('Что хотите раскрыть');
 await f.send(f.click('guide',await f.active()));expect(f.editor.build).toHaveBeenCalledTimes(1);expect((await f.active()).postFormat).toBe('author');expect((await f.active()).angle).toContain('Практический подход');
});
it('composes news after format selection without requesting personal experience',async()=>{
 const f=fixture();await f.send(f.message('Тенденции найма IT в России'));const d=await f.active();await f.send(f.click('build',d));await f.send(f.click('news',d));
 expect(f.editor.build).toHaveBeenCalledTimes(1);expect(f.editor.build.mock.calls[0]![0].postFormat).toBe('news');expect(JSON.stringify(f.telegram.text.mock.calls)).not.toContain('Коротко расскажите');
});
it('collects an explicit experience brief before writing an author post and keeps the selected format on revision',async()=>{
 const f=fixture();await f.send(f.message('Сайт-портфолио с Codex'));const d=await f.active();await f.send(f.click('author',d));await f.send(f.click('experience',d));expect(f.editor.build).not.toHaveBeenCalled();
 await f.send(f.message('Собрала три кейса, выбрала Codex и разместила сайт на GitHub Pages.'));expect(f.editor.build.mock.calls[0]![0].angle).toContain('Собрала три кейса');expect((await f.store.profile(1))!.input).toBeUndefined();
 await f.send(f.click('edit',await f.active()));await f.send(f.message('Уточни формулировку'));expect(f.editor.build.mock.calls[1]![0].postFormat).toBe('author');
});
it('allows changing format explicitly and exposes research sources separately',async()=>{
 const f=fixture();const d=await f.ready();d.research={sources:[{url:'https://docs.example.org/source',title:'Прочитанный источник',text:'Исследовательские факты',accessedAt:'2026-12-02'}],key:'test',searchedAt:'2026-12-02'};await f.store.saveDraft(d);
 await f.send(f.click('research',d));expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('https://docs.example.org/source');
 await f.send(f.click('format',d));await f.send(f.click('news',d));expect((await f.active()).postFormat).toBe('news');
});
it('never retries an already partially delivered long publication automatically',async()=>{
 const f=fixture();await f.ready();await f.connect();await f.send(f.click('publish',await f.active()));f.telegram.publish.mockRejectedValueOnce(new TelegramUnavailable('sendMessage','partial'));
 await f.send(f.click('send',await f.active()));expect((await f.active()).state).toBe('uncertain');await f.send(f.click('send',await f.active()));expect(f.telegram.publish).toHaveBeenCalledTimes(1);expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('только фотография');
});
it('does not change format using stale buttons from a previous generated version',async()=>{
 const f=fixture();const old=await f.ready();await f.send(f.click('short',old));await f.send(f.click('news',old));expect((await f.active()).postFormat).toBe('author');expect(f.editor.build).toHaveBeenCalledTimes(2);
});
it('restores the previous draft format with its usable text if regeneration in another format fails',async()=>{
 const f=fixture(),before=await f.ready();f.editor.build.mockRejectedValueOnce(new ServiceError('RESEARCH_UNAVAILABLE','Источники недоступны.'));await f.send(f.click('news',before));
 expect((await f.active()).state).toBe('ready');expect((await f.active()).postFormat).toBe('author');expect((await f.active()).text).toBe(before.text);expect((await f.active()).previousPostFormat).toBeUndefined();
});

it('migrates the former optional-question default while preserving explicit custom style settings',async()=>{
 const f=fixture();await f.store.saveProfile(1,{style:PREVIOUS_FORMAT_STYLE,drafts:[]});await f.send(f.message('/help'));expect((await f.store.profile(1))!.style).toBe(DEFAULT_STYLE);expect(DEFAULT_STYLE).toContain('только по прямой просьбе');
 const custom='Мой индивидуальный стиль канала';await f.store.saveProfile(1,{style:custom,drafts:[]});await f.send(f.message('/help'));expect((await f.store.profile(1))!.style).toBe(custom);
});
it('routes the reported request to image replacement rather than rewriting the post',async()=>{
 const f=fixture(),old=await f.ready();old.photo={value:'old-photo'};await f.store.saveDraft(old);await f.send(f.click('photo',old));await f.send(f.click('edit',old));await f.send(f.message('найди другую картинку для поста'));
 const result=await f.active();expect(result.text).toBe(old.text);expect(result.photo!.value).toBe('new-photo');expect(result.imageHistory).toContain('old-photo');expect(f.editor.build).toHaveBeenCalledTimes(1);expect(f.editor.replacePhoto).toHaveBeenCalledTimes(1);
});
it('offers automatic replacement from the photo picker and rejects the same photo as a new result',async()=>{
 const f=fixture(),old=await f.ready();old.photo={value:'old-photo'};await f.store.saveDraft(old);await f.send(f.click('photo',old));expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('Найти другое изображение');
 f.editor.replacePhoto.mockResolvedValueOnce({value:'old-photo'});const previews=f.telegram.preview.mock.calls.length;await f.send(f.click('autoimage',old));expect((await f.active()).photo!.value).toBe('old-photo');expect(f.telegram.preview).toHaveBeenCalledTimes(previews);expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('Не удалось найти другое');
});
it('accepts a photo search request while waiting for a manual upload',async()=>{
 const f=fixture(),old=await f.ready();await f.send(f.click('photo',old));await f.send(f.message('Подбери другое изображение'));expect((await f.active()).photo!.value).toBe('new-photo');expect((await f.store.profile(1))!.input).toBeUndefined();expect(f.editor.build).toHaveBeenCalledTimes(1);
});
it('exposes source diagnostics and supports an explicit research retry',async()=>{
 const f=fixture(),old=await f.ready();old.research={key:'test',searchedAt:'2026-12-02',sources:[],diagnostics:{providers:[{name:'brave',status:'HTTP_403',found:0}],candidates:0,read:0,rejected:{},provided:0}};await f.store.saveDraft(old);
 await f.send(f.message('/debug'));expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('HTTP_403');await f.send(f.click('retryresearch',old));expect(f.editor.build.mock.calls.at(-1)![0].research).toBeUndefined();
});
it('allows exactly two successful demo generations and keeps saved posts available after the limit',async()=>{
 const f=fixture(undefined,2);await f.ready();await f.send(f.click('short',await f.active()));const saved=await f.active();expect(await f.store.generations(2)).toBe(2);expect(f.editor.build).toHaveBeenCalledTimes(2);
 await f.send(f.click('short',saved));await f.send(f.click('news',saved));await f.send(f.click('retryresearch',saved));expect(f.editor.build).toHaveBeenCalledTimes(2);expect((await f.active()).state).toBe('ready');expect((await f.active()).postFormat).toBe('author');expect((await f.active()).text).toBe(saved.text);
 await f.send(f.click('open',saved));await f.connect();await f.send(f.click('publish',saved));await f.send(f.click('send',await f.active()));expect(f.telegram.publish).toHaveBeenCalledTimes(1);expect(await f.store.generations(2)).toBe(2);
});
it('does not charge failed generation attempts and never applies the demo limit to the verified owner',async()=>{
 const f=fixture(undefined,2);f.editor.build.mockRejectedValueOnce(new ServiceError('GIGA_TIMEOUT','Ошибка модели'));await f.send(f.message('Исходные материалы для поста.'));await f.build(await f.active());expect(await f.store.generations(2)).toBe(0);
 await f.build(await f.active());expect(await f.store.generations(2)).toBe(1);
 const owner=fixture();await owner.ready();for(let n=0;n<4;n++)await owner.send(owner.click('short',await owner.active()));expect(owner.editor.build).toHaveBeenCalledTimes(5);expect(await owner.store.generations(1)).toBe(0);
});
it('does not reset the lifetime demo quota by deleting a draft or starting again',async()=>{
 const f=fixture(undefined,2);await f.ready();await f.send(f.click('short',await f.active()));await f.send(f.message('/delete '+(await f.active()).id));await f.send(f.message('/start'));await f.send(f.message('Новый материал с новой темой'));await f.build(await f.active());expect(f.editor.build).toHaveBeenCalledTimes(2);expect(await f.store.generations(2)).toBe(2);
});
it('keeps guest editorial identity generic and prevents cross-user draft access',async()=>{
 const f=fixture(undefined,2);const guest=await f.ready();expect(f.editor.build.mock.calls[0]![0].ownerPersona).toBe(false);expect(f.editor.build.mock.calls[0]![1]).not.toContain('Светлан');
 const foreign:Draft={...guest,id:'d999',owner:3,text:'PRIVATE_FOREIGN_TEXT'};await f.store.saveDraft(foreign);await f.send(f.click('open',foreign));expect(JSON.stringify(f.telegram.text.mock.calls)).not.toContain('PRIVATE_FOREIGN_TEXT');expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('recovers a committed generation after an acknowledgement failure without charging or losing it twice',async()=>{
 const f=fixture(undefined,2);await f.send(f.message('Материалы для первого поста.'));f.store.failGenerationReceipt=true;await f.build(await f.active());expect((await f.active()).state).toBe('ready');expect((await f.active()).text).toContain('Готовый пост');expect(await f.store.generations(2)).toBe(1);expect(f.editor.build).toHaveBeenCalledTimes(1);
});
