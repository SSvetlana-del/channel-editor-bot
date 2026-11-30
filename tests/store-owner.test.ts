import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({values:new Map<string,unknown>(),env:{TELEGRAM_BOT_TOKEN:'123:secret',OWNER_TELEGRAM_USERNAME:'Sveta_akina',OWNER_TELEGRAM_ID:undefined as number|undefined,UPSTASH_REDIS_REST_URL:'https://redis.example',UPSTASH_REDIS_REST_TOKEN:'redis-secret'}}));
vi.mock('../src/config.js',()=>({config:()=>f.env,RETENTION:7776000}));
vi.mock('@upstash/redis',()=>({Redis:class{async get(k:string){return f.values.get(k)??null;}async set(k:string,v:unknown,options?:{nx?:boolean}){if(options?.nx&&f.values.has(k))return null;f.values.set(k,v);return 'OK';}}}));
import {Store} from '../src/store.js';
beforeEach(()=>{f.values.clear();f.env.OWNER_TELEGRAM_ID=undefined;});
it('pins the verified Telegram owner ID and does not transfer access when a username is reassigned',async()=>{
 const s=new Store();expect(await s.owner({id:1,username:'sveta_akina'})).toBe(true);expect(await s.owner({id:1,username:'new_name'})).toBe(true);expect(await s.owner({id:2,username:'Sveta_akina'})).toBe(false);expect([...f.values.keys()][0]).toBe('channel-editor:123:owner');
});
it('rejects lookalike usernames and a username typed in a message cannot authorize an account',async()=>{const s=new Store();expect(await s.owner({id:2,username:'Sveta_akina_fake'})).toBe(false);expect(await s.owner({id:2})).toBe(false);});
it('uses an explicitly configured numeric owner without any username matching',async()=>{f.env.OWNER_TELEGRAM_ID=17;const s=new Store();expect(await s.owner({id:1,username:'Sveta_akina'})).toBe(false);expect(await s.owner({id:17})).toBe(true);});
