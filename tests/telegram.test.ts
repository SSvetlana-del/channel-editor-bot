import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('undici',()=>({fetch:f.fetch,EnvHttpProxyAgent:class{}}));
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
