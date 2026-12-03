import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({eval:vi.fn(),values:new Map<string,unknown>(),env:{TELEGRAM_BOT_TOKEN:'123:secret',OWNER_TELEGRAM_USERNAME:'Sveta_akina',OWNER_TELEGRAM_ID:undefined as number|undefined,UPSTASH_REDIS_REST_URL:'https://redis.example',UPSTASH_REDIS_REST_TOKEN:'redis-secret'}}));
vi.mock('../src/config.js',()=>({config:()=>f.env,RETENTION:7776000}));
vi.mock('@upstash/redis',()=>({Redis:class{eval=f.eval;async get(k:string){return f.values.get(k)??null;}async set(k:string,v:unknown,options?:{nx?:boolean}){if(options?.nx&&f.values.has(k))return null;f.values.set(k,v);return 'OK';}}}));
import {Store} from '../src/store.js';
beforeEach(()=>{f.eval.mockReset().mockResolvedValue(1);f.values.clear();f.env.OWNER_TELEGRAM_ID=undefined;});
it('pins the verified Telegram owner ID and does not transfer access when a username is reassigned',async()=>{
 const s=new Store();expect(await s.owner({id:1,username:'sveta_akina'})).toBe(true);expect(await s.owner({id:1,username:'new_name'})).toBe(true);expect(await s.owner({id:2,username:'Sveta_akina'})).toBe(false);expect([...f.values.keys()][0]).toBe('channel-editor:123:owner');
});
it('rejects lookalike usernames and a username typed in a message cannot authorize an account',async()=>{const s=new Store();expect(await s.owner({id:2,username:'Sveta_akina_fake'})).toBe(false);expect(await s.owner({id:2})).toBe(false);});
it('uses an explicitly configured numeric owner without any username matching',async()=>{f.env.OWNER_TELEGRAM_ID=17;const s=new Store();expect(await s.owner({id:1,username:'Sveta_akina'})).toBe(false);expect(await s.owner({id:17})).toBe(true);});

it('saves the generation with a bot-scoped user quota and receipt in one Redis operation',async()=>{
 const s=new Store(),d={id:'d1',owner:2,state:'ready' as const,version:2,createdAt:1,updatedAt:1,items:[],text:'Готовый текст'};
 await s.saveGenerated(d,'d1-2',false);expect(f.eval).toHaveBeenCalledTimes(1);const call=f.eval.mock.calls[0]!;expect(call[1]).toEqual(['channel-editor:123:draft:d1','channel-editor:123:generations:2','channel-editor:123:generation:2:d1-2']);expect(JSON.parse(call[2][0])).toMatchObject({owner:2,state:'ready',text:'Готовый текст'});expect(call[2].slice(2)).toEqual(['0','2']);
});
it('rejects a declined atomic quota write and marks unlimited saves explicitly',async()=>{
 const s=new Store(),d={id:'d1',owner:2,state:'ready' as const,version:2,createdAt:1,updatedAt:1,items:[]};f.eval.mockResolvedValueOnce(0);await expect(s.saveGenerated(d,'d1-2',false)).rejects.toMatchObject({code:'FREE_LIMIT_REACHED'});await s.saveGenerated({...d,owner:1},'d1-2',true);expect(f.eval.mock.calls[1]![2][2]).toBe('1');
});
