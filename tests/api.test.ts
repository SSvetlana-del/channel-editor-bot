import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import type {VercelRequest,VercelResponse} from '../src/vercel-http.js';
const f=vi.hoisted(()=>({owner:vi.fn(),put:vi.fn(),enqueue:vi.fn(),process:vi.fn(),callback:vi.fn(),verify:vi.fn(),configure:vi.fn(),config:vi.fn()}));
vi.mock('../src/config.js',()=>({config:f.config}));
vi.mock('../src/runtime.js',()=>({runtime:()=>({store:{owner:f.owner,putUpdate:f.put},queue:{enqueue:f.enqueue},bot:{process:f.process},telegram:{callback:f.callback}})}));
vi.mock('@upstash/qstash',()=>({Receiver:class{verify=f.verify;}}));
vi.mock('../src/telegram.js',async original=>({...await original<typeof import('../src/telegram.js')>(),Telegram:class{configure=f.configure;}}));
import webhook from '../api/webhook.js';
import worker from '../api/worker.js';
import setup from '../api/setup.js';
function response(){const r={code:0,body:undefined as unknown,status(n:number){this.code=n;return this;},json(v:unknown){this.body=v;return this;},end(){return this;}};return r;}
function req(body:unknown,headers:Record<string,string>={}){return {method:'POST',body,headers} as unknown as VercelRequest;}
const update={update_id:1,message:{message_id:1,text:'Материал',chat:{id:1,type:'private'},from:{id:1,username:'Sveta_akina'}}};
afterEach(()=>vi.unstubAllEnvs());
beforeEach(()=>{vi.resetAllMocks();vi.stubEnv('TELEGRAM_WEBHOOK_SECRET','s'.repeat(48));f.config.mockReturnValue({TELEGRAM_WEBHOOK_SECRET:'s'.repeat(48),TELEGRAM_BOT_TOKEN:'123:fake',APP_URL:'https://editor.example',QSTASH_CURRENT_SIGNING_KEY:'current',QSTASH_NEXT_SIGNING_KEY:'next'});f.owner.mockResolvedValue(true);f.verify.mockResolvedValue(true);f.configure.mockResolvedValue('product_draft_editor_bot');});
it('rejects unauthenticated Telegram webhooks before persisting anything',async()=>{const r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'wrong'}),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.put).not.toHaveBeenCalled();});
it('persists private owner messages before enqueueing and keeps the same dedup nonce on retry',async()=>{
 const r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(200);expect(f.put).toHaveBeenCalledWith(1,update);expect(f.enqueue).toHaveBeenCalledWith({type:'drain',owner:1,nonce:'tg-1'});expect(f.put.mock.invocationCallOrder[0]).toBeLessThan(f.enqueue.mock.invocationCallOrder[0]!);
});
it('accepts other private users for the demo while ignoring group messages',async()=>{
 f.owner.mockResolvedValue(false);let r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(f.put).toHaveBeenCalled();f.put.mockClear();
 r=response();await webhook(req({...update,message:{...update.message,chat:{id:-123,type:'group'}}},{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(f.put).not.toHaveBeenCalled();
});
it('returns a retryable response when QStash enqueueing fails after persistence',async()=>{f.enqueue.mockRejectedValueOnce(Error('queue down'));const r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(503);expect(f.put).toHaveBeenCalled();});
it('checks the exact signed raw QStash body and destination before executing work',async()=>{
 const body='{ "type": "drain", "owner": 1, "nonce": "test" }',r=response();await worker(req(body,{'upstash-signature':'jwt'}),r as unknown as VercelResponse);expect(r.code).toBe(200);expect(f.verify).toHaveBeenCalledWith({body,signature:'jwt',url:'https://editor.example/api/worker'});expect(f.process).toHaveBeenCalledWith({type:'drain',owner:1,nonce:'test'});
});
it('rejects missing or invalid QStash signatures and never runs the bot',async()=>{
 let r=response();await worker(req('{}'),r as unknown as VercelResponse);expect(r.code).toBe(401);f.verify.mockResolvedValue(false);r=response();await worker(req('{}',{'upstash-signature':'bad'}),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.process).not.toHaveBeenCalled();
});
it('rejects an unsigned worker request before reading its body or loading secrets',async()=>{
 f.config.mockImplementation(()=>{throw Error('must not load config');});
 const r=response();await worker(req({unexpected:'parsed body'}),r as unknown as VercelResponse);
 expect(r.code).toBe(401);expect(f.config).not.toHaveBeenCalled();expect(f.verify).not.toHaveBeenCalled();expect(f.process).not.toHaveBeenCalled();
});
it('protects webhook setup with the separate secret header',async()=>{
 let r=response();await setup(req(''),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.configure).not.toHaveBeenCalled();r=response();await setup(req('',{'x-setup-secret':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(200);expect(r.body).toEqual({ok:true,username:'product_draft_editor_bot'});expect(JSON.stringify(r.body)).not.toContain('fake');
});

it('shows configuration field names without exposing credentials when setup validation fails',async()=>{
 const {ConfigurationError}=await import('../src/errors.js');f.config.mockImplementation(()=>{throw new ConfigurationError(['QSTASH_TOKEN','OWNER_TELEGRAM_USERNAME']);});
 const r=response();await setup(req('',{'x-setup-secret':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(503);expect(r.body).toMatchObject({code:'CONFIG_INVALID',fields:['QSTASH_TOKEN','OWNER_TELEGRAM_USERNAME']});expect(JSON.stringify(r.body)).not.toContain('123:fake');expect(f.configure).not.toHaveBeenCalled();
});
it('does not reveal other configuration errors to a request with the wrong setup secret',async()=>{
 f.config.mockImplementation(()=>{throw Error('must not be reached');});const r=response();await setup(req('',{'x-setup-secret':'incorrect'}),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.config).not.toHaveBeenCalled();
});
it('explains when Production has no setup secret',async()=>{
 vi.stubEnv('TELEGRAM_WEBHOOK_SECRET','');const r=response();await setup(req(''),r as unknown as VercelResponse);expect(r.body).toMatchObject({code:'SETUP_SECRET_MISSING'});expect(f.configure).not.toHaveBeenCalled();
});
it('shows the Telegram operation and safe error code for an invalid token',async()=>{
 const {TelegramRejected}=await import('../src/telegram.js');f.configure.mockRejectedValue(new TelegramRejected('getMe',401));const r=response();await setup(req('',{'x-setup-secret':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.body).toMatchObject({code:'TELEGRAM_GETME_401',error:expect.stringContaining('TELEGRAM_BOT_TOKEN')});expect(JSON.stringify(r.body)).not.toContain('123:fake');
});
it('identifies a timeout separately from invalid configuration or an invalid token',async()=>{
 const {TelegramUnavailable}=await import('../src/telegram.js');f.configure.mockRejectedValue(new TelegramUnavailable('setWebhook','timeout'));const r=response();await setup(req('',{'x-setup-secret':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.body).toMatchObject({code:'TELEGRAM_SETWEBHOOK_TIMEOUT'});
});
it('explains the Redis TCP versus REST URL mix-up without exposing the connection string',async()=>{
 const {ConfigurationError}=await import('../src/errors.js');f.config.mockImplementation(()=>{throw new ConfigurationError(['UPSTASH_REDIS_REST_URL'],{UPSTASH_REDIS_REST_URL:'redis_connection'});});
 const r=response();await setup(req('',{'x-setup-secret':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.body).toMatchObject({code:'CONFIG_INVALID',error:expect.stringContaining('строка подключения Redis')});expect(JSON.stringify(r.body)).not.toMatch(/rediss:\/\/|DO_NOT_RETURN/);
});
