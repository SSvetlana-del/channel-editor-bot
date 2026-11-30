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
 vi.mocked(gigaJSON).mockReset().mockResolvedValue({grounded:false,unsupportedClaims:['Выдуманный результат']});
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
it('returns a fact-checked preview with a private voice reminder when a bounded polish is still impersonal',async()=>{
 vi.mocked(gigaText).mockResolvedValue('Портфолио с Codex\n\nCodex предлагает удобный способ создания сайтов. Вам понадобятся следующие инструменты.');
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('Портфолио с Codex');expect(result.notes.join(' ')).toContain('Проверьте авторскую подачу');expect(result.text).not.toContain('Проверьте авторскую подачу');expect(gigaText).toHaveBeenCalledTimes(2);expect(gigaJSON).toHaveBeenCalledTimes(1);
});
it('removes the leaked closing instruction before checking the first-person draft',async()=>{
 vi.mocked(gigaText).mockResolvedValue('Мой подход к портфолио\n\nДелюсь ролью каждого инструмента в этом подходе.\n\nПоследний содержательный пункт: используйте современные технологии!');
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).not.toContain('Последний содержательный пункт');expect(result.text).toContain('Делюсь ролью');
});
it('instructs the fact checker to separate author framing from unsupported first-person accomplishments',async()=>{
 await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(vi.mocked(gigaJSON).mock.calls[0]?.[0]).toContain('первое лицо и авторская подача разрешены');expect(vi.mocked(gigaJSON).mock.calls[0]?.[0]).toContain('неподтверждённых конкретных прошлых действиях');
});
it('repairs an unsupported first-person result once from unchanged sources and rechecks the repaired text',async()=>{
 const materials=[{id:1,text:'как собрать свой сайт-портфолио с помощью Codex за 1 час'},{id:2,text:'Инструменты: GigaChat API — ответы на вопросы; Gradio — веб-чат; Render — размещение приложения.'}];
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('Моё портфолио за час\n\nЯ создала сайт за один час и увеличила число приглашений на собеседование вдвое.').mockResolvedValueOnce('Мой план сайта-портфолио\n\nДелюсь подходом к сборке с Codex: GigaChat API отвечает на вопросы, Gradio создаёт веб-чат, Render размещает приложение.');
 vi.mocked(gigaJSON).mockReset().mockResolvedValueOnce({grounded:false,unsupportedClaims:['Автор уже собрала сайт за час','Приглашений стало вдвое больше']}).mockResolvedValueOnce({grounded:true,unsupportedClaims:[]});
 const result=await new Editor().build({...draft,items:materials,suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toContain('Делюсь подходом');expect(result.text).not.toContain('вдвое');expect(gigaJSON).toHaveBeenCalledTimes(2);
 expect(vi.mocked(gigaText).mock.calls[1]?.[1]).toMatchObject({materials:materials.map(i=>({text:i.text})),factCheckIssues:['Автор уже собрала сайт за час','Приглашений стало вдвое больше']});
 expect(vi.mocked(gigaJSON).mock.calls[1]?.[1]).toMatchObject({text:result.text});expect(result.items.map(i=>i.text)).toEqual(materials.map(i=>i.text));
});
it('keeps publication blocked if the corrected text still has unsupported claims',async()=>{
 vi.mocked(gigaJSON).mockReset().mockResolvedValue({grounded:false,unsupportedClaims:['Неподтверждённый опыт']});
 await expect(new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE)).rejects.toMatchObject({code:'POST_UNGROUNDED',diagnostics:{task:'editor_facts',reason:'ungrounded_after_rewrite',factIssues:['Неподтверждённый опыт']}});
 expect(gigaJSON).toHaveBeenCalledTimes(2);expect(gigaText).toHaveBeenCalledTimes(2);expect(illustration).not.toHaveBeenCalled();
});
it('rechecks facts after a repair with no voice marker instead of stopping at a voice heuristic',async()=>{
 vi.mocked(gigaJSON).mockReset().mockResolvedValueOnce({grounded:false,unsupportedClaims:['Ошибка']}).mockResolvedValueOnce({grounded:true,unsupportedClaims:[]});
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce(text).mockResolvedValueOnce('Портфолио с Codex\n\nCodex предлагает удобный способ создания сайтов. Вам понадобятся инструменты.');
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('Портфолио с Codex');expect(result.notes.join(' ')).toContain('Проверьте авторскую подачу');expect(gigaJSON).toHaveBeenCalledTimes(2);
});
it('accepts natural author phrasing outside the original short list of verbs',async()=>{
 const natural='Сайт-портфолио с Codex\n\nВозвращаюсь к идее сайта: сначала готовлю материалы и структуру, затем выбираю инструменты под задачу.';
 vi.mocked(gigaText).mockResolvedValue(natural);const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toContain('Возвращаюсь к идее');expect(gigaText).toHaveBeenCalledTimes(1);expect(gigaJSON).toHaveBeenCalledTimes(1);
});
it('preserves usable text when an optional voice polish times out and still checks its facts',async()=>{
 const original='Структура портфолио\n\nНачать можно с задачи проекта, затем показать решение, инструменты и подтверждённый результат.';
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce(original).mockRejectedValueOnce(Error('Timeout'));
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toContain('Начать можно с задачи');expect(gigaJSON).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({text:result.text}),expect.anything());
});
it('rejects unsafe claims even when the draft has no recognized author voice marker',async()=>{
 vi.mocked(gigaText).mockResolvedValue('Портфолио с Codex\n\nЭтот инструмент гарантирует десять приглашений на собеседование после публикации сайта.');
 vi.mocked(gigaJSON).mockReset().mockResolvedValue({grounded:false,unsupportedClaims:['Гарантия приглашений не подтверждена']});
 await expect(new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE)).rejects.toMatchObject({code:'POST_UNGROUNDED'});expect(gigaJSON).toHaveBeenCalledTimes(2);
});
it('keeps the usable original when a voice polish breaks the required output format',async()=>{
 const original='Подготовка портфолио\n\nНачать можно с описания задач проекта, структуры сайта и списка материалов.';
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce(original).mockResolvedValueOnce('x'.repeat(900));
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('Начать можно');expect(result.text.length).toBeLessThan(701);expect(gigaJSON).toHaveBeenCalledTimes(1);
});
