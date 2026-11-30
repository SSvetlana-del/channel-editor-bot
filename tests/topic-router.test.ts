import {it,expect,vi,beforeEach} from 'vitest';
vi.mock('../src/gigachat.js',()=>({gigaJSON:vi.fn()}));
vi.mock('../src/web.js',()=>({enrich:vi.fn()}));
import {gigaJSON} from '../src/gigachat.js';
import {enrich} from '../src/web.js';
import {TopicRouter} from '../src/topic-router.js';
const topics=[{id:'g1',title:'Сайт-портфолио',sample:'Сайт-портфолио с Codex, Gradio и Supabase'},{id:'g3',title:'Поиск работы',sample:'Сложности поиска работы'}];
beforeEach(()=>{vi.resetAllMocks();vi.mocked(enrich).mockImplementation(async items=>({items:items.map(i=>({...i,links:i.links??[]})),notes:[]}));});
it('proposes a new independent topic instead of appending job search to portfolio',async()=>{
 const result=await new TopicRouter().route({id:1,text:'Сложности поиска работы'},topics.slice(0,1),'g1');expect(result.target).toBe('new');expect(result.title).toBe('Поиск работы');expect(gigaJSON).not.toHaveBeenCalled();
});
it('uses the text of an unemployment statistics link to suggest the correct draft',async()=>{
 vi.mocked(enrich).mockResolvedValue({items:[{id:4,text:'https://example.org/stats',links:[{url:'https://example.org/stats',text:'Статистика безработицы за год'}]}],notes:[]});
 const result=await new TopicRouter().route({id:4,text:'https://example.org/stats'},topics,'g1');expect(result.target).toBe('g3');expect(result.item!.links).toHaveLength(1);expect(gigaJSON).not.toHaveBeenCalled();
});
it('suggests the single portfolio draft for its continuation with tools',async()=>{
 expect((await new TopicRouter().route({id:2,text:'Инструменты и реализация: GigaChat, LangGraph, Gradio'},topics.slice(0,1),'g1')).target).toBe('g1');
});
it('asks GigaChat to resolve ambiguous notes without changing or publishing sources',async()=>{
 vi.mocked(gigaJSON).mockResolvedValue({target:'g1',title:'Портфолио'});const item={id:5,text:'Инструменты и реализация: Gradio'};
 const result=await new TopicRouter().route(item,topics,'g1');expect(result.target).toBe('g1');expect(result.item).toMatchObject(item);expect(gigaJSON).toHaveBeenCalledWith(expect.stringContaining('Не смешивай'),expect.objectContaining({candidates:topics,recent:'g1'}),expect.anything(),{budgetMs:20000});
});
it('propagates routing failures so saved notes can be assigned manually',async()=>{
 vi.mocked(gigaJSON).mockRejectedValue(Error('Timeout'));await expect(new TopicRouter().route({id:6,text:'Другая мысль'},topics)).rejects.toThrow('Timeout');
});
