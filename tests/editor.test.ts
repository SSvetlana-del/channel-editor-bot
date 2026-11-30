import {it,expect,vi,beforeEach} from 'vitest';
vi.mock('../src/gigachat.js',()=>({gigaJSON:vi.fn(),gigaText:vi.fn()}));
vi.mock('../src/web.js',()=>({enrich:vi.fn(),illustration:vi.fn()}));
import {gigaJSON,gigaText} from '../src/gigachat.js';
import {enrich,illustration} from '../src/web.js';
import {formatPost} from '../src/post-format.js';
import {Editor} from '../src/editor.js';
import {DEFAULT_STYLE,type Draft} from '../src/types.js';
const draft:Draft={id:'d1',owner:1,state:'collecting',createdAt:1,updatedAt:1,version:1,items:[{id:1,text:'Команда заранее выбирает метрику и фиксирует критерий остановки эксперимента.'}]};
const text='Выберите метрику до запуска\n\nЗаранее договоритесь, по какому показателю оцените эксперимент.';
beforeEach(()=>{vi.resetAllMocks();vi.mocked(enrich).mockImplementation(async items=>({items:items.map(i=>({...i,links:i.links??[]})),notes:[]}));vi.mocked(gigaText).mockResolvedValue(text);vi.mocked(gigaJSON).mockResolvedValueOnce({grounded:true,reason:''}).mockResolvedValue({imageQuery:'product experiment'});});
it('checks the generated post against original materials before returning the preview',async()=>{
 const result=await new Editor().build(draft,DEFAULT_STYLE);expect(result.text).toBe(formatPost(text,draft.items[0]!.text));expect(gigaJSON).toHaveBeenCalledTimes(1);expect(vi.mocked(gigaJSON).mock.calls[0]?.[1]).toMatchObject({text:formatPost(text,draft.items[0]!.text),materials:[{text:draft.items[0]!.text}]});expect(gigaText).toHaveBeenCalledTimes(1);
});
it('rejects unsupported metrics or invented personal experience before publication',async()=>{
 vi.mocked(gigaJSON).mockReset().mockResolvedValueOnce({grounded:false,reason:'Invented metric'});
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
it('keeps the photo source metadata available for an automatically selected CC0 image',async()=>{
 vi.mocked(illustration).mockResolvedValue({value:'https://upload.wikimedia.org/a.jpg',credit:'Author · CC0\nhttps://commons.wikimedia.org/wiki/File:A.jpg',attributionOptional:true});
 expect((await new Editor().build(draft,DEFAULT_STYLE)).photo?.credit).toContain('CC0');
});

it('handles a post about research with quotes and paragraphs without a writer JSON contract',async()=>{
 const source='Почему “нет времени на исследования” — самая дорогая экономия\n\n«Давайте быстрее сделаем» может оказаться кредитом: после запуска приходится переделывать решение.';
 const output='«Нет времени на исследования» — дорогая экономия\n\nПроверка предположений до разработки помогает заметить, какое решение не стоит строить. Так команда может сократить объём будущих переделок.';
 vi.mocked(gigaText).mockResolvedValue(output);const result=await new Editor().build({...draft,items:[{id:1,text:source}],suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toBe(formatPost(output,source));expect(gigaText).toHaveBeenCalledWith(expect.stringContaining('без JSON'),expect.objectContaining({materials:[expect.objectContaining({text:source})]}));
});
it('rewrites an overly long plain-text reply once without truncating it mechanically',async()=>{
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('x'.repeat(900)).mockResolvedValueOnce(text);const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toBe(formatPost(text,draft.items[0]!.text));expect(gigaText).toHaveBeenCalledTimes(2);expect(vi.mocked(gigaText).mock.calls[1]?.[1]).toMatchObject({previousAttempt:formatPost('x'.repeat(900),draft.items[0]!.text)});
});
it('preserves the material and fails explicitly if the bounded rewrite is still invalid',async()=>{
 vi.mocked(gigaText).mockResolvedValue('x'.repeat(900));await expect(new Editor().build(draft,DEFAULT_STYLE)).rejects.toMatchObject({code:'EDITOR_TEXT_INVALID',diagnostics:{task:'editor_text',issues:[{path:'text',code:'too_long'}]}});expect(gigaText).toHaveBeenCalledTimes(2);expect(gigaJSON).not.toHaveBeenCalled();
});
it('uses topic keywords for images without asking the model for another JSON reply',async()=>{
 const result=await new Editor().build(draft,DEFAULT_STYLE);expect(result.text).toBe(formatPost(text,draft.items[0]!.text));expect(gigaJSON).toHaveBeenCalledTimes(1);expect(gigaText).toHaveBeenCalledTimes(1);expect(illustration).toHaveBeenCalledWith('data analysis computer');
});
it('preserves the checked post if the optional plain image query fails for an unknown topic',async()=>{
 const d={...draft,items:[{id:1,text:'Вечерняя прогулка помогает переключиться после насыщенного дня.'}]};
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('Вечерняя прогулка\n\nПосле насыщенного дня полезно переключиться и немного пройтись.').mockRejectedValueOnce(Error('image query unavailable'));
 const result=await new Editor().build(d,DEFAULT_STYLE);expect(result.text).toContain('Вечерняя прогулка');expect(result.notes.join(' ')).toContain('Текст готов');expect(illustration).not.toHaveBeenCalled();
});

it('keeps the checked post if the photo provider unexpectedly throws',async()=>{
 vi.mocked(illustration).mockRejectedValueOnce(Error('provider failed'));const result=await new Editor().build(draft,DEFAULT_STYLE);expect(result.text).toContain('Выберите метрику');expect(result.notes.join(' ')).toContain('Текст готов');
});
it('rewrites informal body address once and passes the formal text to the fact checker',async()=>{
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('Портфолио\n\nТы можешь подготовить материалы и начать работу с сайтом.').mockResolvedValueOnce('Портфолио\n\nВы можете подготовить материалы и начать работу с сайтом.');const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('Вы можете');expect(gigaText).toHaveBeenCalledTimes(2);
});
it('retains the explicitly requested ending preference with the built draft',async()=>{
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE,'Добавь вывод и вопрос');expect(result.endingPreference).toEqual({conclusion:true,question:true});
});
