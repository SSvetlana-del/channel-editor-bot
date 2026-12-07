import {it,expect,vi,beforeEach} from 'vitest';
import type {VercelRequest,VercelResponse} from '../src/vercel-http.js';
import {ConfigurationError} from '../src/errors.js';
const f=vi.hoisted(()=>({config:vi.fn()}));
vi.mock('../src/config.js',()=>({config:f.config}));
import health from '../api/health.js';
function response(){return {code:0,body:undefined as unknown,status(n:number){this.code=n;return this;},json(body:unknown){this.body=body;return this;}};}
beforeEach(()=>vi.resetAllMocks());
it('reports only invalid variable names when configuration validation fails',()=>{
 f.config.mockImplementation(()=>{throw new ConfigurationError(['OWNER_TELEGRAM_USERNAME','QSTASH_TOKEN']);});const r=response();health({} as VercelRequest,r as unknown as VercelResponse);expect(r.code).toBe(503);expect(r.body).toMatchObject({ok:false,configuration:{valid:false,invalidFields:['OWNER_TELEGRAM_USERNAME','QSTASH_TOKEN']}});
});
it('never includes valid credentials or raw unexpected errors in health responses',()=>{
 const r=response();f.config.mockReturnValue({TELEGRAM_BOT_TOKEN:'DO_NOT_RETURN'});health({} as VercelRequest,r as unknown as VercelResponse);expect(r.code).toBe(200);expect(JSON.stringify(r.body)).not.toContain('DO_NOT_RETURN');
 f.config.mockImplementation(()=>{throw Error('DO_NOT_RETURN');});health({} as VercelRequest,r as unknown as VercelResponse);expect(JSON.stringify(r.body)).not.toContain('DO_NOT_RETURN');
});
