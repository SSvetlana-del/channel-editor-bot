import {it,expect} from 'vitest';
import {formatPost,postEntities,sentenceCaseTitle,topicImageQuery,endingPolicy,toolAgreement,informalReaderAddress} from '../src/post-format.js';
it('uses sentence case for the reported title while preserving Codex',()=>{
 expect(sentenceCaseTitle('Создай Сайт-Портфолио За Час с Codex','как собрать свой сайт-портфолио с помощью Codex за 1 час')).toBe('Создай сайт-портфолио за час с Codex');
});
it('preserves names supplied by the author and leaves English product names unchanged',()=>{
 expect(sentenceCaseTitle('Как Собрать Портфолио Для Яндекса с GigaChat','собрать портфолио для Яндекса с GigaChat')).toBe('Как собрать портфолио для Яндекса с GigaChat');
});
it('adds an appropriate emoji and removes the mechanical final question block',()=>{
 const post=formatPost('Создай Сайт-Портфолио За Час с Codex\n\nПодготовь материалы и опиши задачу.\nВопрос:\nКак быстро создать профессиональное портфолио?','сайт-портфолио с Codex');
 expect(post).toBe('💻 Создайте сайт-портфолио за час с Codex\n\nПодготовь материалы и опиши задачу.');
});
it('does not add a second headline emoji or erase a legitimate question in the post',()=>{
 const post='🔎 Зачем нужны исследования?\n\nПеред разработкой полезно проверить предположения.';expect(formatPost(post,'исследования')).toBe(post);
});
it('uses UTF-16 heading offsets and never formats the body or attribution as bold',()=>{
 const title='💻 Портфолио с Codex',text=title+'\n\nТекст <сайта> & примеры.';expect(postEntities(text)).toEqual([{type:'bold',offset:0,length:title.length}]);
});
it('keeps JSON-looking content invalid instead of disguising it with an emoji',()=>expect(formatPost('{"text":"post"}','тема')).toBe('{"text":"post"}'));
it('selects a neutral computer photo query for the portfolio topic',()=>expect(topicImageQuery('сайт-портфолио с Codex')).toBe('laptop desk'));

it('preserves product names with an initial lowercase Latin letter',()=>expect(sentenceCaseTitle('iOS и продуктовые метрики','iOS')).toBe('iOS и продуктовые метрики'));
it('keeps exactly one emoji grapheme for the reported two-emoji heading and decorated body',()=>{
 const value=formatPost('Собери портфолио за час с Codex 💻🖥\n\n💡 Описание работы. ✅ Последний пункт.','портфолио');
 const emojis=[...new Intl.Segmenter('ru',{granularity:'grapheme'}).segment(value)].filter(s=>/\p{Extended_Pictographic}/u.test(s.segment));expect(emojis).toHaveLength(1);expect(value).toContain('💻 Соберите портфолио');expect(value).not.toContain('✅');
});
it('keeps a joined emoji as one grapheme and removes further body emojis',()=>{
 const value=formatPost('👩‍💻 Рабочий процесс\n\n📊 Описание процесса.','тема');expect(value.startsWith('👩‍💻 ')).toBe(true);expect(value).not.toContain('📊');
});
it('fixes singular tool predicates and leaves the compound subject plural',()=>{
 const input='- GigaChat API — отвечают на вопросы;\n- LangGraph и LangChain — организуют диалог;\n- Gradio — создают чат;\n- Supabase (PostgreSQL) — хранят историю и принимают заявки;\n- Render — размещают приложение.';
 expect(toolAgreement(input)).toBe('- GigaChat API — отвечает на вопросы;\n- LangGraph и LangChain — организуют диалог;\n- Gradio — создаёт чат;\n- Supabase (PostgreSQL) — хранит историю и принимает заявки;\n- Render — размещает приложение.');
 expect(toolAgreement('Gradio — ответы, которые помогают пользователям.')).toBe('Gradio — ответы, которые помогают пользователям.');
});
it('removes the default conclusion and permits a requested conclusion or question without service labels',()=>{
 const raw='Портфолио\n\nСодержательное описание.\n\nВывод: используйте современные инструменты.\n\nВопрос: С чего вы начнёте?';
 expect(formatPost(raw,'портфолио')).toBe('💻 Портфолио\n\nСодержательное описание.');
 const revised=formatPost(raw,'портфолио','Добавь вывод и вопрос в конце');expect(revised).toContain('используйте современные инструменты.');expect(revised).toContain('С чего вы начнёте?');expect(revised).not.toMatch(/Вывод:|Вопрос:/);
});
it('removes the reported generic summary paragraph by default',()=>{
 expect(formatPost('Портфолио\n\nRender размещает приложение.\n\nТакой подход экономит время и ресурсы, помогая показать навыки.','портфолио')).toBe('💻 Портфолио\n\nRender размещает приложение.');
});
it('retains explicitly requested endings on subsequent edits and allows their removal',()=>{
 expect(endingPolicy('Сократи текст',{conclusion:true,question:true})).toEqual({conclusion:true,question:true});expect(endingPolicy('Убери вывод и вопрос',{conclusion:true,question:true})).toEqual({conclusion:false,question:false});expect(endingPolicy('Не добавляй вывод и вопрос')).toEqual({conclusion:false,question:false});
});
it('detects informal reader address without mistaking formal imperatives or literal quotes for it',()=>{
 expect(informalReaderAddress('Выберите инструменты и соберите сайт.')).toBe(false);expect(informalReaderAddress('Соберите сайт. Ты можете начать с текста.')).toBe(true);expect(informalReaderAddress('Автор назвал материал «Создай сайт сам».')).toBe(false);
});
it('removes the reported instruction paragraph and generic savings outro from the old post',()=>{
 const raw='Создайте сайт-портфолио с Codex\n\nGradio создаёт чат.\n\nЭтот подход сэкономит ваше время и ресурсы, позволив показать проекты.\n\nПоследний содержательный пункт: используйте современные технологии!';
 const post=formatPost(raw,'портфолио');expect(post).toBe('💻 Создайте сайт-портфолио с Codex\n\nGradio создаёт чат.');expect(post).not.toContain('Последний содержательный пункт');
});
it.each(['Вывод/Вопрос:','Вывод / Вопрос:','Вывод и вопрос:','Вопрос/Вывод:'])('removes the reported combined service label and its unsolicited author question: %s',label=>{
 const raw='Портфолио\n\nГотовый сайт можно разместить на GitHub Pages.\n\n'+label+' Какой элемент вашего будущего портфолио требует наибольшего внимания?';
 const result=formatPost(raw,'портфолио');expect(result).toContain('Готовый сайт можно разместить');expect(result).not.toContain('вашего будущего');expect(result).not.toMatch(/Вывод|Вопрос/);
});
it('keeps the question but strips a combined label in news or explicitly requested endings',()=>{
 const result=formatPost('Найм\n\nДанные относятся к указанному периоду.\n\nВывод/Вопрос: Если вы сейчас в поиске, как обстоят дела?','рынок труда',undefined,{conclusion:true,question:true});
 expect(result).toContain('Если вы сейчас в поиске');expect(result).not.toMatch(/Вывод\/Вопрос:|Вопрос:/);
});
it('removes an unlabelled reader question while preserving substantive sentences in the same paragraph',()=>{
 const result=formatPost('Портфолио\n\nЯ бы начала с подготовки материалов. Какой элемент вашего портфолио требует внимания? С чего вы планируете начать?','портфолио');
 expect(result).toContain('Я бы начала с подготовки материалов.');expect(result).not.toContain('требует внимания');expect(result).not.toContain('планируете начать');
});
it('preserves questions in a quoted prompt and the middle of an author explanation',()=>{
 const raw='Портфолио\n\nЧто показать в кейсе? Я бы описала задачу и свою роль.\n\nПример запроса: «Как выстроить структуру портфолио?»';
 expect(formatPost(raw,'портфолио')).toContain('Что показать в кейсе?');expect(formatPost(raw,'портфолио')).toContain('«Как выстроить структуру портфолио?»');
});
