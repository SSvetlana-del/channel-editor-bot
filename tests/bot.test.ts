import {it,expect,vi} from 'vitest';
import {Bot} from '../src/bot.js';
import {TelegramRejected} from '../src/telegram.js';
import {ServiceError} from '../src/errors.js';
import {DEFAULT_STYLE,LEGACY_DEFAULT_STYLE,PREVIOUS_DEFAULT_STYLE,PREVIOUS_EDITORIAL_STYLE,type Draft,type Profile,type Update,type Work} from '../src/types.js';
import {PhotoDownloadError} from '../src/web.js';
import type {StorePort} from '../src/store.js';
class MemoryStore implements StorePort {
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
function fixture(){
 const store=new MemoryStore(),queue={enqueue:vi.fn(async(_work:Work,_when?:number)=>{})};
 const telegram={text:vi.fn(async(_id:number,_text:string,_buttons?:unknown)=>1),preview:vi.fn(async()=>{}),callback:vi.fn(async()=>{}),channel:vi.fn(async()=>({id:-1001234567,title:'Канал продакта',username:'product_channel'})),publish:vi.fn(async()=>77)};
 const editor={build:vi.fn(async(d:Draft,_style:string,_revision?:string)=>({text:'Готовый пост о продуктовом решении с практическим выводом для читателя.',items:d.items,photo:d.photo,notes:[]}))};
 const bot=new Bot(store,telegram,queue,editor);let sequence=1;
 const message=(text:string,extra:Record<string,unknown>={}):Update=>({update_id:sequence++,message:{message_id:1,chat:{id:1,type:'private'},from:{id:1},text,...extra}});
 const click=(action:string,d:Draft):Update=>({update_id:sequence++,callback_query:{id:'callback',from:{id:1},data:`${action}:${d.id}:${d.version}`,message:{message_id:2,chat:{id:1,type:'private'}}}});
 async function send(u:Update){await store.putUpdate(1,u);await bot.process({type:'drain',owner:1,nonce:`test-${u.update_id}`});}
 async function active(){return (await store.draft((await store.profile(1))!.active!))!;}
 async function ready(){await send(message('Почему команда выбирает метрику до запуска эксперимента.'));await send(click('build',await active()));return active();}
 async function connect(){await send(message('/channel @product_channel'));}
 return {store,queue,telegram,editor,bot,message,click,send,active,ready,connect};
}
it('collects multiple forwarded materials before calling the editor and never publishes a preview',async()=>{
 const f=fixture();await f.send(f.message('Первое наблюдение о проблеме пользователей.',{forward_origin:{type:'channel',chat:{id:-1001234567,username:'source_channel'},message_id:44}}));await f.send(f.message('Второй вывод для будущего поста.'));
 expect(f.editor.build).not.toHaveBeenCalled();expect((await f.active()).items).toHaveLength(2);expect((await f.active()).items[0]?.origin).toBe('https://t.me/source_channel/44');
 await f.send(f.click('build',await f.active()));expect(f.editor.build).toHaveBeenCalledWith(expect.anything(),DEFAULT_STYLE,undefined);expect(f.telegram.preview).toHaveBeenCalledTimes(1);expect(f.telegram.publish).not.toHaveBeenCalled();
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
 const f=fixture();await f.send(f.message('Первое наблюдение о продукте.'));const first=await f.active();await f.send(f.message('Второе наблюдение о пользователях.'));await f.send(f.click('build',first));expect(f.editor.build).toHaveBeenCalledTimes(1);expect(f.editor.build.mock.calls[0]?.[0].items).toHaveLength(2);expect((await f.active()).state).toBe('ready');
});
it('keeps safe model diagnostics with the failed draft and exposes them only through the owner flow',async()=>{
 const f=fixture();await f.send(f.message('Исходное наблюдение о важности исследований.'));f.editor.build.mockRejectedValueOnce(new ServiceError('GIGA_INVALID_JSON_FACT_CHECK','Не удалось проверить утверждения.',{task:'fact_check',reason:'schema',issues:[{path:'grounded',code:'invalid_type'}]}));
 await f.send(f.click('build',await f.active()));await f.send(f.message('/debug'));expect((await f.active()).items).toHaveLength(1);expect((await f.active()).errorDiagnostics?.task).toBe('fact_check');expect(JSON.stringify(f.telegram.text.mock.calls)).toContain('grounded: invalid_type');expect(f.telegram.publish).not.toHaveBeenCalled();
});
it('migrates only the previous default style and keeps user-authored styles intact',async()=>{
 const f=fixture();await f.store.saveProfile(1,{style:LEGACY_DEFAULT_STYLE,drafts:[]});await f.ready();expect((await f.store.profile(1))?.style).toBe(DEFAULT_STYLE);expect(DEFAULT_STYLE).toContain('Личный канал Светланы');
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
