import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({fetch:vi.fn(),lookup:vi.fn()}));
vi.mock('undici',async original=>({...await original<typeof import('undici')>(),fetch:f.fetch,EnvHttpProxyAgent:class{}}));
vi.mock('node:dns/promises',()=>({lookup:f.lookup}));
import {readArticleRecord} from '../src/web.js';
const article='<html><head><title>OpenAI Codex</title><meta property="article:published_time" content="2026-10-12"></head><body><article>Подробная инструкция OpenAI Codex: как описать структуру сайта, подготовить материалы, проверить результат и разместить проект.</article></body></html>';
const html=(text:string)=>new Response(text,{headers:{'Content-Type':'text/html'}});
beforeEach(()=>{vi.resetAllMocks();f.lookup.mockResolvedValue([{address:'93.184.216.34',family:4}]);});
it('reads publication metadata and article body without navigation',async()=>{
 f.fetch.mockResolvedValueOnce(html(article));const r=await readArticleRecord('https://docs.example.org/guide');expect(r).toMatchObject({title:'OpenAI Codex',url:'https://docs.example.org/guide',publishedAt:'2026-10-12T00:00:00.000Z'});expect(r.text).toContain('Подробная инструкция');
});
it('resolves a Brave confirmation screen and returns only the target article as evidence',async()=>{
 f.fetch.mockResolvedValueOnce(html('<title>Brave Search</title><p>Check this link before continuing</p><a href="https://docs.example.org/guide">Continue</a>')).mockResolvedValueOnce(html(article));
 const r=await readArticleRecord('https://search.brave.com/go/v1/example');expect(r.url).toBe('https://docs.example.org/guide');expect(r.title).toBe('OpenAI Codex');expect(r.text).not.toContain('Check this link');expect(f.fetch).toHaveBeenCalledTimes(2);
});
it('does not follow ambiguous search confirmation links',async()=>{
 f.fetch.mockResolvedValueOnce(html('<a href="https://a.example/">A</a><a href="https://b.example/">B</a>'));
 await expect(readArticleRecord('https://search.brave.com/go/v1/example')).rejects.toThrow('Ambiguous');expect(f.fetch).toHaveBeenCalledTimes(1);
});
it('checks the target address again when resolving a search confirmation page',async()=>{
 f.lookup.mockResolvedValueOnce([{address:'93.184.216.34',family:4}]).mockResolvedValueOnce([{address:'127.0.0.1',family:4}]);
 f.fetch.mockResolvedValueOnce(html('<a href="https://private.example/">Continue</a>'));
 await expect(readArticleRecord('https://search.brave.com/go/v1/example')).rejects.toThrow('Private');expect(f.fetch).toHaveBeenCalledTimes(1);
});
it('retains the numeric access failure without including response bodies or credentials',async()=>{
 f.fetch.mockResolvedValueOnce(new Response('PRIVATE_RESPONSE',{status:403}));await expect(readArticleRecord('https://docs.example.org/guide')).rejects.toThrow('HTTP_403');
});
