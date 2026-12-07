import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('undici',()=>({fetch:f.fetch,EnvHttpProxyAgent:class{},FormData:globalThis.FormData}));
vi.mock('../src/web.js',()=>({downloadPhoto:vi.fn()}));
import {downloadPhoto} from '../src/web.js';
import {Telegram,TelegramRejected} from '../src/telegram.js';
const ok=(result:unknown)=>Response.json({ok:true,result});
beforeEach(()=>vi.resetAllMocks());
it('checks both the human administrator and the bot posting permission',async()=>{
 f.fetch.mockResolvedValueOnce(ok({id:-1001234567,type:'channel',title:'Продукт',username:'product_channel'})).mockResolvedValueOnce(ok({id:77})).mockResolvedValueOnce(ok({status:'creator'})).mockResolvedValueOnce(ok({status:'administrator',can_post_messages:true}));
 expect(await new Telegram('123:fake').channel('@product_channel',1)).toMatchObject({id:-1001234567,title:'Продукт'});
 const members=f.fetch.mock.calls.slice(-2).map(call=>JSON.parse(call[1].body).user_id);expect(members).toEqual([1,77]);
});
it.each([{status:'member'},{status:'administrator',can_post_messages:false}])('rejects insufficient channel access %j',async bot=>{
 f.fetch.mockResolvedValueOnce(ok({id:-1001234567,type:'channel',title:'Продукт'})).mockResolvedValueOnce(ok({id:77})).mockResolvedValueOnce(ok({status:'creator'})).mockResolvedValueOnce(ok(bot));await expect(new Telegram('123:fake').channel('@product_channel',1)).rejects.toThrow();
});
it.each([{status:'member'},{status:'administrator',can_post_messages:false},{status:'administrator'}])('refuses to lend bot posting rights to a human without posting permission %j',async author=>{
 f.fetch.mockResolvedValueOnce(ok({id:-1001234567,type:'channel',title:'Канал'})).mockResolvedValueOnce(ok({id:77})).mockResolvedValueOnce(ok(author)).mockResolvedValueOnce(ok({status:'administrator',can_post_messages:true}));
 await expect(new Telegram('123:fake').channel('@product_channel',1)).rejects.toThrow('правом публикации');
});
it('allows a channel administrator with explicit posting permission',async()=>{
 f.fetch.mockResolvedValueOnce(ok({id:-1001234567,type:'channel',title:'Канал'})).mockResolvedValueOnce(ok({id:77})).mockResolvedValueOnce(ok({status:'administrator',can_post_messages:true})).mockResolvedValueOnce(ok({status:'administrator',can_post_messages:true}));
 await expect(new Telegram('123:fake').channel('@product_channel',1)).resolves.toMatchObject({id:-1001234567});
});
it('sends the attribution in the actual channel photo caption',async()=>{
 f.fetch.mockResolvedValue(ok({message_id:9}));await new Telegram('123:fake').publish(-1001234567,'Пост',{value:'photo-file-id',credit:'Автор · CC BY 4.0\nhttps://commons.wikimedia.org/wiki/File:A.jpg'});
 expect(JSON.parse(f.fetch.mock.calls[0]![1].body)).toMatchObject({chat_id:-1001234567,photo:'photo-file-id',caption:expect.stringContaining('CC BY 4.0')});
});
it('distinguishes an explicit Telegram rejection from an ambiguous network failure',async()=>{
 f.fetch.mockResolvedValueOnce(Response.json({ok:false,description:'rejected'})).mockRejectedValueOnce(Error('socket lost'));
 await expect(new Telegram('123:fake').publish(-1001234567,'Пост')).rejects.toBeInstanceOf(TelegramRejected);await expect(new Telegram('123:fake').publish(-1001234567,'Пост')).rejects.not.toBeInstanceOf(TelegramRejected);
});
it('registers ordered webhook deliveries with a secret and preserves pending messages',async()=>{
 f.fetch.mockResolvedValueOnce(ok({username:'product_draft_editor_bot'})).mockImplementation(async()=>ok(true));await new Telegram('123:fake').configure('https://editor.example/','s'.repeat(48));
 const payload=JSON.parse(f.fetch.mock.calls[2]![1].body);expect(payload).toEqual({url:'https://editor.example/api/webhook',secret_token:'s'.repeat(48),allowed_updates:['message','callback_query'],max_connections:1,drop_pending_updates:false});
});
it('retains only the operation and numeric code from a Telegram rejection',async()=>{
 f.fetch.mockResolvedValueOnce(Response.json({ok:false,error_code:401,description:'DO_NOT_LOG_SECRET_OR_URL'},{status:401}));
 try{await new Telegram('123:fake').configure('https://editor.example','s'.repeat(48));throw Error('expected failure');}
 catch(e){expect(e).toMatchObject({operation:'getMe',status:401});expect(JSON.stringify(e)).not.toContain('DO_NOT_LOG_SECRET_OR_URL');}
});
it('formats the title in both the text preview and channel publication without Markdown',async()=>{
 f.fetch.mockImplementation(async()=>ok({message_id:1}));const bot=new Telegram('123:fake'),text='💻 Портфолио с Codex\n\nТекст с <угловыми скобками> & примерами.';
 await bot.preview(1,text,undefined,[]);await bot.publish(-1001234567,text);
 for(const call of f.fetch.mock.calls){const body=JSON.parse(call[1].body);expect(body.entities).toEqual([{type:'bold',offset:0,length:text.split('\n')[0]!.length}]);expect(body.text).toBe(text);expect(body.parse_mode).toBeUndefined();}
});
it('uploads downloaded Wikimedia bytes and includes bold caption entities plus attribution',async()=>{
 vi.mocked(downloadPhoto).mockResolvedValue({bytes:new Uint8Array([255,216,255,217]),contentType:'image/jpeg'});f.fetch.mockResolvedValueOnce(ok({message_id:1}));
 const text='💻 Портфолио с Codex\n\nТекст поста.';await new Telegram('123:fake').publish(-1001234567,text,{value:'https://thumb.wikimedia.org/photo.jpg',credit:'Author · CC BY 4.0'});
 const body=f.fetch.mock.calls[0]![1].body as FormData;expect(body.get('photo')).toBeInstanceOf(Blob);expect(body.get('caption')).toContain('CC BY 4.0');expect(JSON.parse(String(body.get('caption_entities')))).toEqual([{type:'bold',offset:0,length:text.split('\n')[0]!.length}]);expect(f.fetch.mock.calls[0]![1].headers).toBeUndefined();
});
it('omits source and illustration text from the actual caption for CC0 photos, including legacy drafts',async()=>{
 f.fetch.mockResolvedValueOnce(ok({message_id:1}));await new Telegram('123:fake').publish(-1001234567,'💻 Портфолио\n\nТекст поста.',{value:'photo-file-id',credit:'Иллюстрация: freddie marriage · CC0\nhttps://commons.wikimedia.org/?curid=61739578'});
 const body=JSON.parse(f.fetch.mock.calls[0]![1].body);expect(body.caption).toBe('💻 Портфолио\n\nТекст поста.');expect(body.caption).not.toContain('commons.wikimedia');
});
it('previews long posts as a photograph followed by full text with controls',async()=>{
 f.fetch.mockImplementation(async()=>ok({message_id:1}));const text='💻 Портфолио\n\n'+('Подробное объяснение. ').repeat(70);await new Telegram('123:fake').preview(1,text,{value:'photo-file-id'},[[{text:'Правка',callback_data:'edit:d1:1'}]]);
 expect(f.fetch.mock.calls).toHaveLength(2);expect(JSON.parse(f.fetch.mock.calls[0]![1].body).caption).toBe('');expect(JSON.parse(f.fetch.mock.calls[1]![1].body)).toMatchObject({text,entities:[{type:'bold',offset:0,length:'💻 Портфолио'.length}],reply_markup:{inline_keyboard:expect.anything()}});
});
it('publishes the full long text and returns its message ID',async()=>{
 f.fetch.mockResolvedValueOnce(ok({message_id:1})).mockResolvedValueOnce(ok({message_id:2}));const text='💻 Портфолио\n\n'+('Подробный текст. ').repeat(90);expect(await new Telegram('123:fake').publish(-1001234567,text,{value:'file'})).toBe(2);expect(JSON.parse(f.fetch.mock.calls[1]![1].body).text).toBe(text);
});
it('marks even explicit rejection of text after a delivered photograph as partial delivery',async()=>{
 f.fetch.mockResolvedValueOnce(ok({message_id:1})).mockResolvedValueOnce(Response.json({ok:false,error_code:400}));
 await expect(new Telegram('123:fake').publish(-1001234567,'💻 Тема\n\n'+'Текст. '.repeat(200),{value:'file'})).rejects.toMatchObject({reason:'partial'});
});
it('updates the visible bot name and both descriptions without changing its username or webhook',async()=>{
 f.fetch.mockImplementation(async()=>ok(true));await new Telegram('123:fake').presentation();expect(f.fetch.mock.calls.map(c=>c[0].split('/').at(-1))).toEqual(['setMyName','setMyDescription','setMyShortDescription']);expect(JSON.parse(f.fetch.mock.calls[0]![1].body).name).toBe('ПостМастер');
});
