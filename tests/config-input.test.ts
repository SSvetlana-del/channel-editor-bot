import {it,expect} from 'vitest';
import {normalizeRestURL,restURLProblem} from '../src/config-input.js';
it.each(['https://example.upstash.io','"https://example.upstash.io"',"'https://example.upstash.io'",'UPSTASH_REDIS_REST_URL="https://example.upstash.io"',"export UPSTASH_REDIS_REST_URL='https://example.upstash.io'",'example.upstash.io','  HTTPS://example.upstash.io  '])('normalizes the unambiguous URL input %s',value=>{
 const normalized=normalizeRestURL(value);expect(normalized).toBe('https://example.upstash.io');expect(restURLProblem(normalized)).toBeUndefined();
});
it.each([
 [undefined,'missing'],['','missing'],['rediss://default:DO_NOT_RETURN@redis.example:6379','redis_connection'],
 ['UPSTASH_REDIS_REST_TOKEN=DO_NOT_RETURN','wrong_variable'],['DO_NOT_RETURN_TOKEN','not_https'],
 ['https://console.upstash.com/redis/database','dashboard_url'],['https://example.upstash.io/get/key','root_required'],
 ['https://user:DO_NOT_RETURN@example.upstash.io','root_required'],['https:// invalid','invalid_url'],
 ['UPSTASH_REDIS_REST_URL=https://example.upstash.io\nUPSTASH_REDIS_REST_TOKEN=DO_NOT_RETURN','multiple_values'],
] as const)('classifies a mistaken input without returning its value', (value,reason)=>{
 expect(restURLProblem(normalizeRestURL(value))).toBe(reason);expect(JSON.stringify(restURLProblem(normalizeRestURL(value)))).not.toContain('DO_NOT_RETURN');
});
