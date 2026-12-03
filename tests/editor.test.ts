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
 expect(result.text).toBe(formatPost(output,source));expect(gigaText).toHaveBeenCalledWith(expect.stringContaining('без JSON'),expect.objectContaining({materials:[expect.objectContaining({text:source})]}),expect.anything());
});
it('rewrites an overly long plain-text reply once without truncating it mechanically',async()=>{
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce('x'.repeat(3300)).mockResolvedValueOnce(text);const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toBe(formatPost(text,draft.items[0]!.text));expect(gigaText).toHaveBeenCalledTimes(2);expect(vi.mocked(gigaText).mock.calls[1]?.[1]).toMatchObject({previousAttempt:formatPost('x'.repeat(3300),draft.items[0]!.text)});
});
it('preserves the material and fails explicitly if the bounded rewrite is still invalid',async()=>{
 vi.mocked(gigaText).mockResolvedValue('x'.repeat(3300));await expect(new Editor().build(draft,DEFAULT_STYLE)).rejects.toMatchObject({code:'EDITOR_TEXT_INVALID',diagnostics:{task:'editor_text',issues:[{path:'text',code:'too_long'}]}});expect(gigaText).toHaveBeenCalledTimes(2);expect(gigaJSON).not.toHaveBeenCalled();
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
 expect(result.text).toContain('Начать можно с задачи');expect(gigaJSON).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({text:result.text}),expect.anything(),expect.anything());
});
it('rejects unsafe claims even when the draft has no recognized author voice marker',async()=>{
 vi.mocked(gigaText).mockResolvedValue('Портфолио с Codex\n\nЭтот инструмент гарантирует десять приглашений на собеседование после публикации сайта.');
 vi.mocked(gigaJSON).mockReset().mockResolvedValue({grounded:false,unsupportedClaims:['Гарантия приглашений не подтверждена']});
 await expect(new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE)).rejects.toMatchObject({code:'POST_UNGROUNDED'});expect(gigaJSON).toHaveBeenCalledTimes(2);
});
it('keeps the usable original when a voice polish breaks the required output format',async()=>{
 const original='Подготовка портфолио\n\nНачать можно с описания задач проекта, структуры сайта и списка материалов.';
 vi.mocked(gigaText).mockReset().mockResolvedValueOnce(original).mockResolvedValueOnce('x'.repeat(3300));
 const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text).toContain('Начать можно');expect(result.text.length).toBeLessThan(3001);expect(gigaJSON).toHaveBeenCalledTimes(1);
});
it('selects only the approved author examples and includes actual research separately from style references',async()=>{
 const research={sources:[{url:'https://docs.example.org/guide',title:'Инструкция по Codex',text:'Дополнительные факты о работе инструмента',accessedAt:'2026-12-02'}],searchedAt:'2026-12-02',key:'test'};
 const gather=vi.fn(async()=>research);const result=await new Editor({gather}).build({...draft,postFormat:'author',suppressPhoto:true},DEFAULT_STYLE);
 const payload=vi.mocked(gigaText).mock.calls[0]![1] as {styleReferences:{format:string;text:string}[];researchSources:unknown[]};
 expect(payload.styleReferences).toHaveLength(2);expect(payload.styleReferences.every(e=>e.format==='author')).toBe(true);expect(payload.styleReferences[0]!.text).not.toContain('за час');expect(payload.researchSources).toEqual(research.sources);expect(result.research).toEqual(research);
 expect(vi.mocked(gigaJSON).mock.calls[0]![1]).toMatchObject({researchSources:research.sources});expect(vi.mocked(gigaJSON).mock.calls[0]![1]).not.toHaveProperty('styleReferences');
});
it('writes news without first-person pressure and ends with a reader question',async()=>{
 const news='Что происходит с наймом в IT\n\nПо данным площадки, конкуренция выросла. Показатель описывает активные резюме относительно вакансий за указанный период. Разные специализации сталкиваются с разными условиями.';
 vi.mocked(gigaText).mockResolvedValue(news);const result=await new Editor().build({...draft,postFormat:'news',items:[{id:1,text:'Рынок труда IT в России: как проходит поиск работы'}],suppressPhoto:true},DEFAULT_STYLE);
 expect(gigaText).toHaveBeenCalledTimes(1);expect(result.text).toMatch(/\?$/);expect(result.text).toContain('Если вы сейчас ищете работу');expect(result.notes.join(' ')).not.toContain('авторскую подачу');expect(result.endingPreference).toEqual({conclusion:true,question:true});
 const payload=vi.mocked(gigaText).mock.calls[0]![1] as {styleReferences:{format:string}[]};expect(payload.styleReferences.every(e=>e.format==='news')).toBe(true);
});
it('supports explicit removal of the default news question and preserves it on later edits',async()=>{
 vi.mocked(gigaJSON).mockReset().mockResolvedValue({grounded:true,unsupportedClaims:[]});
 vi.mocked(gigaText).mockResolvedValue('Рынок труда\n\nПо данным площадки, условия найма различаются по специализациям и уровню опыта. Статистика относится к указанному периоду.');
 const first=await new Editor().build({...draft,postFormat:'news',suppressPhoto:true},DEFAULT_STYLE,'Убери вопрос');expect(first.endingPreference!.question).toBe(false);expect(first.text).not.toContain('?');
 const second=await new Editor().build({...draft,postFormat:'news',endingPreference:first.endingPreference,suppressPhoto:true},DEFAULT_STYLE,'Уточни формулировку');expect(second.text).not.toContain('?');
});
it('does not present a news overview as researched when no additional pages were read',async()=>{
 const gather=vi.fn(async()=>({sources:[],searchedAt:'2026-12-02',key:'test'}));await expect(new Editor({gather}).build({...draft,postFormat:'news'},DEFAULT_STYLE)).rejects.toMatchObject({code:'RESEARCH_UNAVAILABLE'});expect(gigaText).not.toHaveBeenCalled();
});
it('accepts a substantive long post instead of forcing it into the old 700-character limit',async()=>{
 const long='Как я подхожу к сайту-портфолио\n\nДелюсь последовательностью подготовки. '+('Сначала определяю задачу страницы и подбираю материалы для кейсов. ').repeat(20);
 vi.mocked(gigaText).mockResolvedValue(long);const result=await new Editor().build({...draft,suppressPhoto:true},DEFAULT_STYLE);expect(result.text.length).toBeGreaterThan(1000);expect(gigaText).toHaveBeenCalledTimes(1);
});
it('uses the owner experience brief as evidence and keeps reference examples outside the fact checker',async()=>{
 const angle='Я собрала три кейса и разместила сайт на GitHub Pages.';await new Editor().build({...draft,postFormat:'author',angle,suppressPhoto:true},DEFAULT_STYLE);
 expect(vi.mocked(gigaJSON).mock.calls[0]![1]).toMatchObject({authorBrief:angle});expect(vi.mocked(gigaText).mock.calls[0]![1]).toMatchObject({angle});
});
it('removes single asterisk emphasis left by the model as well as Markdown headings',async()=>{
 const {plainText}=await import('../src/editor.js');expect(plainText('## Инструменты\n\n*LangGraph и LangChain* помогают организовать диалог.')).toBe('Инструменты\n\nLangGraph и LangChain помогают организовать диалог.');
});
it('removes the reported author ending without changing the last substantive paragraph',async()=>{
 const body='Как собрать сайт-портфолио без навыков программирования\n\nХочу рассказать про Codex. Подготовьте тексты и изображения, затем опишите структуру сайта.\n\nТакой подход удобен тем, что вы сразу видите результат и можете вносить коррективы.\n\nВывод/Вопрос: Какой элемент вашего будущего портфолио требует наибольшего внимания?';
 vi.mocked(gigaText).mockResolvedValue(body);const result=await new Editor().build({...draft,postFormat:'author',suppressPhoto:true},DEFAULT_STYLE);
 expect(result.text).toContain('можете вносить коррективы.');expect(result.text).not.toContain('Вывод/Вопрос');expect(result.text).not.toContain('требует наибольшего внимания');expect(result.endingPreference).toEqual({conclusion:false,question:false});
});
it('does not repeat the unavailable-research warning on a cached revision of the same draft',async()=>{
 vi.mocked(gigaJSON).mockReset().mockResolvedValue({grounded:true});const research={key:'test',searchedAt:'2026-12-02',sources:[],warning:'Черновик подготовлен только по вашим материалам'};const gather=vi.fn(async()=>research);
 const source={...draft,items:[{id:1,text:'Подробные авторские материалы о том, как выбирать метрику до запуска эксперимента и согласовывать критерии остановки.'}],suppressPhoto:true};
 const first=await new Editor({gather}).build(source,DEFAULT_STYLE);expect(first.notes.join(' ')).toContain('только по вашим материалам');const next=await new Editor({gather}).build({...source,research},DEFAULT_STYLE,'Сократи');expect(next.notes.join(' ')).not.toContain('только по вашим материалам');
});
it('tries a different photo and excludes the current Commons file even at another thumbnail size',async()=>{
 const old='https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Old.jpg/1200px-Old.jpg',alias=old.replace('1200px','1280px');vi.mocked(illustration).mockResolvedValueOnce({value:alias}).mockResolvedValueOnce({value:'https://thumb.wikimedia.org/new.jpg'});
 const image=await new Editor().replacePhoto({...draft,title:'Сайт-портфолио',photo:{value:old}},'найди другую картинку для поста');expect(image!.value).toBe('https://thumb.wikimedia.org/new.jpg');expect(illustration).toHaveBeenCalledWith(expect.anything(),[old]);expect(gigaText).not.toHaveBeenCalled();
});
it('does not assign the bot owner identity or profession to a guest author',async()=>{
 await new Editor().build({...draft,ownerPersona:false,suppressPhoto:true},DEFAULT_STYLE);expect(vi.mocked(gigaText).mock.calls[0]![0]).toContain('Не называй его Светланой');expect(vi.mocked(gigaText).mock.calls[0]![0]).not.toContain('Автор канала — Светлана');
});
