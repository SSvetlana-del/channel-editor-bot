import {it,expect,vi,beforeEach} from 'vitest';
vi.mock('../src/gigachat.js',()=>({gigaJSON:vi.fn(),gigaText:vi.fn()}));
vi.mock('../src/web.js',()=>({enrich:vi.fn(),illustration:vi.fn()}));
import {gigaJSON,gigaText} from '../src/gigachat.js';
import {enrich,illustration} from '../src/web.js';
import {formatPost} from '../src/post-format.js';
import {Editor} from '../src/editor.js';
import {DEFAULT_STYLE,type Draft} from '../src/types.js';
const draft:Draft={id:'d1',owner:1,state:'collecting',createdAt:1,updatedAt:1,version:1,items:[{id:1,text:'Команда заранее выбирает метрику и фиксирует критерий остановки эксперимента.'}]};
const text='Как я смотрю на метрику эксперимента\n\nДля меня важно заранее договориться, по какому показателю оценивать результат.';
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
 const output='Почему я считаю исследования полезными\n\nМне близка мысль: проверка предположений до разработки помогает заметить, какое решение не стоит строить.';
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
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('Вечерняя прогулка\n\nМне нравится идея переключиться после насыщенного дня и немного пройтись.').mockRejectedValueOnce(Error('image query unavailable'));
 const result=await new Editor().build(d,DEFAULT_STYLE);expect(result.text).toContain('Вечерняя прогулка');expect(result.notes.join(' ')).toContain('Текст готов');expect(illustration).not.toHaveBeenCalled();
});

it('keeps the checked post if the photo provider unexpectedly throws',async()=>{
 vi.mocked(illustration).mockRejectedValueOnce(Error('provider failed'));const result=await new Editor().build(draft,DEFAULT_STYLE);expect(result.text).toContain('Для меня важно');expect(result.notes.join(' ')).toContain('Текст готов');
});
it('rewrites informal body address once and passes the formal text to the fact checker',async()=>{
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('Мой подход к портфолио\n\nДелюсь планом: ты можешь подготовить материалы и начать работу с сайтом.').mockResolvedValueOnce('Мой подход к портфолио\n\nДелюсь планом: вы можете подготовить материалы и начать работу с сайтом.');const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('вы можете');expect(gigaText).toHaveBeenCalledTimes(2);
});
it('retains the explicitly requested ending preference with the built draft',async()=>{
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE,'Добавь вывод и вопрос');expect(result.endingPreference).toEqual({conclusion:true,question:true});
});
it('rewrites an impersonal advertisement into the author voice in the existing bounded attempt',async()=>{
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('Сайт с Codex\n\nCodex предлагает простой способ создать профессиональное портфолио. Вам понадобятся инструменты.').mockResolvedValueOnce('Мой подход к портфолио\n\nДелюсь набором инструментов и тем, какую задачу решает каждый из них.');
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('Делюсь');expect(gigaText).toHaveBeenCalledTimes(2);expect(vi.mocked(gigaText).mock.calls[0]?.[0]).toContain('Светлана, продакт-менеджер');
});
it('does not publish a repeatedly impersonal result as a successful personal draft',async()=>{
 vi.mocked(gigaText).mockResolvedValue('Портфолио с Codex\n\nCodex предлагает удобный способ создания сайтов. Вам понадобятся следующие инструменты.');
 await expect(new Editor().build(draft,DEFAULT_STYLE)).rejects.toMatchObject({code:'EDITOR_VOICE_INVALID'});expect(gigaText).toHaveBeenCalledTimes(2);expect(gigaJSON).not.toHaveBeenCalled();
});
it('removes the leaked closing instruction before checking the first-person draft',async()=>{
 vi.mocked(gigaText).mockResolvedValue('Мой подход к портфолио\n\nДелюсь ролью каждого инструмента в этом подходе.\n\nПоследний содержательный пункт: используйте современные технологии!');
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).not.toContain('Последний содержательный пункт');expect(result.text).toContain('Делюсь ролью');
});
it('instructs the fact checker to separate author framing from unsupported first-person accomplishments',async()=>{
 await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(vi.mocked(gigaJSON).mock.calls[0]?.[0]).toContain('первое лицо и авторская подача разрешены');expect(vi.mocked(gigaJSON).mock.calls[0]?.[0]).toContain('неподтверждённых конкретных прошлых действиях');
});
