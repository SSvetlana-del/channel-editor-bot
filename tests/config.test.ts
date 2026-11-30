import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {config} from '../src/config.js';
import {ConfigurationError} from '../src/errors.js';
beforeEach(()=>{
 const env={TELEGRAM_BOT_TOKEN:'123:fake_token',TELEGRAM_WEBHOOK_SECRET:'s'.repeat(48),APP_URL:'https://editor.example',UPSTASH_REDIS_REST_URL:'https://redis.example',UPSTASH_REDIS_REST_TOKEN:'redis-secret',QSTASH_TOKEN:'queue-secret',QSTASH_CURRENT_SIGNING_KEY:'current',QSTASH_NEXT_SIGNING_KEY:'next',GIGACHAT_CREDENTIALS:'giga-secret',OWNER_TELEGRAM_USERNAME:'Sveta_akina'};
 for(const [key,value] of Object.entries(env))vi.stubEnv(key,value);vi.stubEnv('OWNER_TELEGRAM_ID',undefined);
});
afterEach(()=>vi.unstubAllEnvs());
it('normalizes copied whitespace, an optional empty ID and the username @ prefix',()=>{
 vi.stubEnv('OWNER_TELEGRAM_ID','');vi.stubEnv('OWNER_TELEGRAM_USERNAME',' @Sveta_akina ');vi.stubEnv('TELEGRAM_BOT_TOKEN',' 123:fake_token\n');
 expect(config()).toMatchObject({OWNER_TELEGRAM_USERNAME:'Sveta_akina',TELEGRAM_BOT_TOKEN:'123:fake_token'});expect(config().OWNER_TELEGRAM_ID).toBeUndefined();
});
it('identifies all missing required fields and owner configuration without retaining input values',()=>{
 vi.stubEnv('QSTASH_TOKEN',undefined);vi.stubEnv('GIGACHAT_CREDENTIALS',undefined);vi.stubEnv('OWNER_TELEGRAM_USERNAME',undefined);
 try{config();throw Error('expected failure');}catch(e){expect(e).toBeInstanceOf(ConfigurationError);expect((e as ConfigurationError).fields).toEqual(expect.arrayContaining(['QSTASH_TOKEN','GIGACHAT_CREDENTIALS','OWNER_TELEGRAM_USERNAME']));expect(JSON.stringify(e)).not.toMatch(/redis-secret|fake_token|queue-secret/);}
});
it.each(['not a URL','https://editor.example/api/webhook','http://editor.example','https://user:password@editor.example'])('identifies an invalid APP_URL without throwing an unclassified URL error: %s',url=>{
 vi.stubEnv('APP_URL',url);expect(()=>config()).toThrow(ConfigurationError);try{config();}catch(e){expect((e as ConfigurationError).fields).toContain('APP_URL');}
});
it('explains the secret format rather than accepting a short or Cyrillic secret',()=>{
 vi.stubEnv('TELEGRAM_WEBHOOK_SECRET','секрет');try{config();throw Error('expected failure');}catch(e){expect((e as ConfigurationError).fields).toContain('TELEGRAM_WEBHOOK_SECRET');}
});
it('uses a single pasted .env REST URL assignment as the actual Redis client URL',()=>{
 vi.stubEnv('UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_URL="https://example.upstash.io"');expect(config().UPSTASH_REDIS_REST_URL).toBe('https://example.upstash.io');
});
it('identifies a Redis connection-string format while omitting its embedded credentials',()=>{
 vi.stubEnv('UPSTASH_REDIS_REST_URL','rediss://default:DO_NOT_RETURN@redis.example:6379');try{config();throw Error('expected rejection');}catch(e){expect(e).toMatchObject({fields:['UPSTASH_REDIS_REST_URL'],problems:{UPSTASH_REDIS_REST_URL:'redis_connection'}});expect(JSON.stringify(e)).not.toContain('DO_NOT_RETURN');}
});
