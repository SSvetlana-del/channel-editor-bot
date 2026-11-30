import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {z} from 'zod';
const f=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('undici',()=>({fetch:f.fetch,Agent:class{},EnvHttpProxyAgent:class{}}));
const oauth=()=>Response.json({access_token:'fake-access-token',expires_at:Date.now()+3600000});
const reply=(content:unknown,finish='stop')=>Response.json({choices:[{message:{content},finish_reason:finish}]});
beforeEach(()=>{vi.resetModules();vi.resetAllMocks();vi.stubEnv('GIGACHAT_CREDENTIALS','fake-authorization-key');vi.stubEnv('GIGACHAT_MODEL','GigaChat');});
afterEach(()=>vi.unstubAllEnvs());
it('requests ordinary post text without functions or a JSON response schema',async()=>{
 const text='Почему «нет времени на исследования» — дорогая экономия\n\nКоманда экономит неделю, а потом переделывает решение.';
 f.fetch.mockResolvedValueOnce(oauth()).mockResolvedValueOnce(reply(text));const {gigaText}=await import('../src/gigachat.js');
 expect(await gigaText('Верни только текст',{source:'Текст с «кавычками» и\nабзацем'})).toBe(text);
 const body=JSON.parse(f.fetch.mock.calls[1]![1].body);expect(body.function_call).toBe('none');expect(body.functions).toBeUndefined();expect(body.response_format).toBeUndefined();expect(JSON.parse(body.messages[1].content)).toEqual({source:'Текст с «кавычками» и\nабзацем'});
});
it('never accepts a blocked or truncated plain-text post',async()=>{
 f.fetch.mockResolvedValueOnce(oauth()).mockResolvedValueOnce(reply('partial','length'));const {gigaText}=await import('../src/gigachat.js');await expect(gigaText('text',{})).rejects.toMatchObject({code:'EDITOR_TEXT_TRUNCATED'});
 f.fetch.mockResolvedValueOnce(reply('refusal','blacklist'));await expect(gigaText('text',{})).rejects.toMatchObject({code:'GIGA_OUTPUT_BLOCKED'});expect(f.fetch).toHaveBeenCalledTimes(3);
});
it('bounds an optional image query to its own short request budget',async()=>{
 f.fetch.mockResolvedValueOnce(oauth()).mockResolvedValueOnce(Response.json({choices:[{message:{function_call:{name:'provide_result',arguments:{imageQuery:''}}},finish_reason:'function_call'}]}));
 const {gigaJSON}=await import('../src/gigachat.js');expect(await gigaJSON('image',{},z.object({imageQuery:z.string()}),{budgetMs:20000})).toEqual({imageQuery:''});const body=JSON.parse(f.fetch.mock.calls[1]![1].body);expect(body.function_call).toEqual({name:'provide_result'});
});
