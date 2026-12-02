import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('undici',()=>({fetch:f.fetch,EnvHttpProxyAgent:class{}}));
vi.mock('../src/web.js',()=>({readArticleRecord:vi.fn(),publicURL:vi.fn(async raw=>new URL(raw))}));
vi.mock('../src/gigachat.js',()=>({gigaText:vi.fn()}));
import {readArticleRecord} from '../src/web.js';
import {gigaText} from '../src/gigachat.js';
import {Researcher,researchKey,parseSearchResults} from '../src/research.js';
import type {Draft} from '../src/types.js';
const draft:Draft={id:'d1',owner:1,version:1,state:'collecting',createdAt:1,updatedAt:1,postFormat:'author',title:'Codex сайт портфолио',items:[{id:1,text:'Как собрать сайт портфолио без навыков программирования'}]};
beforeEach(()=>{vi.resetAllMocks();vi.mocked(gigaText).mockResolvedValue('OpenAI Codex сайт портфолио\nCodex portfolio website');f.fetch.mockResolvedValue(new Response('<rss><channel><item><title>Codex сайт портфолио</title><link>https://docs.example.org/codex</link><description>НЕ ИСПОЛЬЗОВАТЬ СНИППЕТ</description></item></channel></rss>'));vi.mocked(readArticleRecord).mockResolvedValue({url:'https://docs.example.org/codex',title:'Codex сайт портфолио',text:'OpenAI Codex помогает собрать сайт портфолио по описанию. Это прочитанная страница с подробностями работы инструмента.',publishedAt:'2026-01-10T00:00:00.000Z'});});
it('parses discovery results without treating snippets as evidence',()=>{
 expect(parseSearchResults('<rss><channel><item><title>Codex</title><link>https://a.example/</link><description>Заявление без проверки</description></item></channel></rss>','rss')).toEqual([{title:'Codex',url:'https://a.example/'}]);
 expect(parseSearchResults('<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2F">Текст</a>','html')).toEqual([{title:'Текст',url:'https://a.example/'}]);
});
it('uses only read pages as research and deduplicates results',async()=>{
 const result=await new Researcher().gather(draft);expect(result.sources).toHaveLength(1);expect(result.sources[0]!.text).toContain('прочитанная страница');expect(result.sources[0]!.text).not.toContain('СНИППЕТ');expect(readArticleRecord).toHaveBeenCalled();expect(result.sources[0]!.publishedAt).toBe('2026-01-10T00:00:00.000Z');
});
it('returns an honest warning instead of made-up facts when search or reading fails',async()=>{
 f.fetch.mockRejectedValue(Error('Provider down'));vi.mocked(readArticleRecord).mockRejectedValue(Error('Unreadable'));const r=await new Researcher().gather(draft);expect(r.sources).toEqual([]);expect(r.warning).toContain('только по вашим материалам');
 f.fetch.mockResolvedValue(new Response('<rss><channel><item><title>Codex портфолио</title><link>https://a.example/</link></item></channel></rss>'));vi.mocked(readArticleRecord).mockRejectedValue(Error('Unreadable'));expect((await new Researcher().gather(draft)).sources).toEqual([]);
});
it('rejects future-dated and unrelated pages',async()=>{
 vi.mocked(readArticleRecord).mockResolvedValue({url:'https://docs.example.org/codex',title:'Codex сайт портфолио',text:'Описание OpenAI Codex и сайта',publishedAt:'2099-01-01T00:00:00Z'});expect((await new Researcher().gather(draft)).sources).toEqual([]);
 vi.mocked(readArticleRecord).mockResolvedValue({url:'https://docs.example.org/other',title:'Кулинария',text:'Совершенно другая тема',publishedAt:undefined});expect((await new Researcher().gather(draft)).sources).toEqual([]);
});
it('reuses research on revisions but invalidates it when topic, sources or format change',async()=>{
 const researcher=new Researcher(),result=await researcher.gather(draft);f.fetch.mockClear();vi.mocked(gigaText).mockClear();
 expect(await researcher.gather({...draft,research:result,text:'Новый текст'})).toEqual(result);expect(f.fetch).not.toHaveBeenCalled();expect(gigaText).not.toHaveBeenCalled();
 expect(researchKey({...draft,postFormat:'news'})).not.toBe(result.key);expect(researchKey({...draft,items:[{id:2,text:'Иная тема'}]})).not.toBe(result.key);
});
it('recognizes Brave links as discovery only, including confirmation links',()=>{
 const page='<div class="snippet" data-type="web"><a href="/go/v1/test"><div class="title">OpenAI Codex</div></a></div>';
 expect(parseSearchResults(page,'brave')).toEqual([{url:'https://search.brave.com/go/v1/test',title:'OpenAI Codex'}]);
});
it('excludes search-engine pages and an unrelated template sharing the Codex name',async()=>{
 vi.mocked(readArticleRecord).mockResolvedValue({url:'https://search.brave.com/go/test',title:'Brave Search',text:'Codex portfolio website',publishedAt:undefined});expect((await new Researcher().gather(draft)).sources).toEqual([]);
 vi.mocked(readArticleRecord).mockResolvedValue({url:'https://framer.example.org/codex',title:'Codex portfolio website template',text:'Codex website portfolio шаблон для дизайнера',publishedAt:undefined});expect((await new Researcher().gather(draft)).sources).toEqual([]);
});
it('uses supplied already-read links even when search providers fail',async()=>{
 f.fetch.mockRejectedValue(Error('Provider down'));vi.mocked(readArticleRecord).mockRejectedValue(Error('Unavailable'));
 const r=await new Researcher().gather({...draft,title:'Исследования',items:[{id:1,text:'Статья об исследованиях',links:[{url:'https://source.example.org/research',text:'Подробный материал об исследованиях: методика, ограничения и примеры применения в продуктовой работе.'}]}]});expect(r.sources).toHaveLength(1);expect(r.diagnostics!.provided).toBe(1);expect(r.warning).toBeUndefined();
});
it('uses official reference pages as a real reading fallback when search is blocked',async()=>{
 f.fetch.mockRejectedValue(Error('Provider down'));const r=await new Researcher().gather(draft);expect(r.sources.length).toBeGreaterThan(0);expect(r.warning).toBeUndefined();expect(r.diagnostics!.providers.every(p=>p.status==='UNAVAILABLE')).toBe(true);
});
it('keeps original topic keywords and English Codex discovery even when the model gives only Russian queries',async()=>{
 vi.mocked(gigaText).mockResolvedValue('создание сайтов без программирования\nсборка портфолио для продакта');await new Researcher().gather(draft);const calls=f.fetch.mock.calls.map(c=>decodeURIComponent(String(c[0])).replace(/\+/g,' ')).join('\n');expect(calls).toContain('OpenAI Codex website portfolio documentation');expect(calls).toContain('Codex сайт портфолио');
});
