import {it,expect,vi,beforeEach} from 'vitest';
import type {VercelRequest,VercelResponse} from '@vercel/node';
const f=vi.hoisted(()=>({owner:vi.fn(),put:vi.fn(),enqueue:vi.fn(),process:vi.fn(),callback:vi.fn(),verify:vi.fn(),configure:vi.fn()}));
vi.mock('../src/config.js',()=>({config:()=>({TELEGRAM_WEBHOOK_SECRET:'s'.repeat(48),TELEGRAM_BOT_TOKEN:'123:fake',APP_URL:'https://editor.example',QSTASH_CURRENT_SIGNING_KEY:'current',QSTASH_NEXT_SIGNING_KEY:'next'})}));
vi.mock('../src/runtime.js',()=>({runtime:()=>({store:{owner:f.owner,putUpdate:f.put},queue:{enqueue:f.enqueue},bot:{process:f.process},telegram:{callback:f.callback}})}));
vi.mock('@upstash/qstash',()=>({Receiver:class{verify=f.verify;}}));
vi.mock('../src/telegram.js',()=>({Telegram:class{configure=f.configure;}}));
import webhook from '../api/webhook.js';
import worker from '../api/worker.js';
import setup from '../api/setup.js';
function response(){const r={code:0,body:undefined as unknown,status(n:number){this.code=n;return this;},json(v:unknown){this.body=v;return this;},end(){return this;}};return r;}
function req(body:unknown,headers:Record<string,string>={}){return {method:'POST',body,headers} as unknown as VercelRequest;}
const update={update_id:1,message:{message_id:1,text:'Материал',chat:{id:1,type:'private'},from:{id:1,username:'Sveta_akina'}}};
beforeEach(()=>{vi.resetAllMocks();f.owner.mockResolvedValue(true);f.verify.mockResolvedValue(true);f.configure.mockResolvedValue('product_draft_editor_bot');});
it('rejects unauthenticated Telegram webhooks before persisting anything',async()=>{const r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'wrong'}),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.put).not.toHaveBeenCalled();});
it('persists private owner messages before enqueueing and keeps the same dedup nonce on retry',async()=>{
 const r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(200);expect(f.put).toHaveBeenCalledWith(1,update);expect(f.enqueue).toHaveBeenCalledWith({type:'drain',owner:1,nonce:'tg-1'});expect(f.put.mock.invocationCallOrder[0]).toBeLessThan(f.enqueue.mock.invocationCallOrder[0]!);
});
it('ignores other users and group messages',async()=>{
 f.owner.mockResolvedValue(false);let r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(f.put).not.toHaveBeenCalled();
 r=response();await webhook(req({...update,message:{...update.message,chat:{id:-123,type:'group'}}},{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(f.put).not.toHaveBeenCalled();
});
it('returns a retryable response when QStash enqueueing fails after persistence',async()=>{f.enqueue.mockRejectedValueOnce(Error('queue down'));const r=response();await webhook(req(update,{'x-telegram-bot-api-secret-token':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(503);expect(f.put).toHaveBeenCalled();});
it('checks the exact signed raw QStash body and destination before executing work',async()=>{
 const body='{ "type": "drain", "owner": 1, "nonce": "test" }',r=response();await worker(req(body,{'upstash-signature':'jwt'}),r as unknown as VercelResponse);expect(r.code).toBe(200);expect(f.verify).toHaveBeenCalledWith({body,signature:'jwt',url:'https://editor.example/api/worker'});expect(f.process).toHaveBeenCalledWith({type:'drain',owner:1,nonce:'test'});
});
it('rejects missing or invalid QStash signatures and never runs the bot',async()=>{
 let r=response();await worker(req('{}'),r as unknown as VercelResponse);expect(r.code).toBe(401);f.verify.mockResolvedValue(false);r=response();await worker(req('{}',{'upstash-signature':'bad'}),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.process).not.toHaveBeenCalled();
});
it('protects webhook setup with the separate secret header',async()=>{
 let r=response();await setup(req(''),r as unknown as VercelResponse);expect(r.code).toBe(401);expect(f.configure).not.toHaveBeenCalled();r=response();await setup(req('',{'x-setup-secret':'s'.repeat(48)}),r as unknown as VercelResponse);expect(r.code).toBe(200);expect(r.body).toEqual({ok:true,username:'product_draft_editor_bot'});expect(JSON.stringify(r.body)).not.toContain('fake');
});
