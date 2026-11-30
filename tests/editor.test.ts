import {it,expect,vi,beforeEach} from 'vitest';
vi.mock('../src/gigachat.js',()=>({gigaJSON:vi.fn()}));
vi.mock('../src/web.js',()=>({enrich:vi.fn(),illustration:vi.fn()}));
import {gigaJSON} from '../src/gigachat.js';
import {enrich,illustration} from '../src/web.js';
import {Editor} from '../src/editor.js';
import {DEFAULT_STYLE,type Draft} from '../src/types.js';
const draft:Draft={id:'d1',owner:1,state:'collecting',createdAt:1,updatedAt:1,version:1,items:[{id:1,text:'Команда заранее выбирает метрику и фиксирует критерий остановки эксперимента.'}]};
const text='Выберите метрику до запуска\n\nЗаранее договоритесь, по какому показателю оцените эксперимент.';
beforeEach(()=>{vi.resetAllMocks();vi.mocked(enrich).mockImplementation(async items=>({items:items.map(i=>({...i,links:i.links??[]})),notes:[]}));vi.mocked(gigaJSON).mockResolvedValueOnce({text,imageQuery:'product experiment'}).mockResolvedValueOnce({grounded:true,reason:''});});
it('checks the generated post against original materials before returning the preview',async()=>{
 const result=await new Editor().build(draft,DEFAULT_STYLE);expect(result.text).toBe(text);expect(gigaJSON).toHaveBeenCalledTimes(2);expect(vi.mocked(gigaJSON).mock.calls[1]?.[1]).toMatchObject({text,materials:[{text:draft.items[0]!.text}]});
});
it('rejects unsupported metrics or invented personal experience before publication',async()=>{
 vi.mocked(gigaJSON).mockReset().mockResolvedValueOnce({text,imageQuery:''}).mockResolvedValueOnce({grounded:false,reason:'Invented metric'});
 await expect(new Editor().build(draft,DEFAULT_STYLE)).rejects.toMatchObject({code:'POST_UNGROUNDED'});
});
it('does not interpret an unreadable link or an uncaptioned photo as factual source material',async()=>{
 await expect(new Editor().build({...draft,items:[{id:1,text:'https://example.org/',photo:'file'}]},DEFAULT_STYLE)).rejects.toMatchObject({code:'SOURCE_EMPTY'});expect(gigaJSON).not.toHaveBeenCalled();
});
it('keeps the explicit photo replacement and does not pick another stock image on revision',async()=>{
 const result=await new Editor().build({...draft,items:[{...draft.items[0]!,photo:'old'}],photo:{value:'replacement'}},DEFAULT_STYLE,'Сократи');expect(result.photo?.value).toBe('replacement');expect(illustration).not.toHaveBeenCalled();
});
it('respects the remove-photo action during subsequent revisions',async()=>{
 const result=await new Editor().build({...draft,items:[{...draft.items[0]!,photo:'old'}],suppressPhoto:true},DEFAULT_STYLE,'Сократи');expect(result.photo).toBeUndefined();expect(illustration).not.toHaveBeenCalled();
});
it('preserves the attribution for an automatically selected ready-made image',async()=>{
 vi.mocked(illustration).mockResolvedValue({value:'https://upload.wikimedia.org/a.jpg',credit:'Author · CC BY 4.0\nhttps://commons.wikimedia.org/wiki/File:A.jpg'});
 expect((await new Editor().build(draft,DEFAULT_STYLE)).photo?.credit).toContain('CC BY');
});
