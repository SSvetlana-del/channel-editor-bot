import {it,expect} from 'vitest';
import {formatPost,postEntities,sentenceCaseTitle,topicImageQuery} from '../src/post-format.js';
it('uses sentence case for the reported title while preserving Codex',()=>{
 expect(sentenceCaseTitle('Создай Сайт-Портфолио За Час с Codex','как собрать свой сайт-портфолио с помощью Codex за 1 час')).toBe('Создай сайт-портфолио за час с Codex');
});
it('preserves names supplied by the author and leaves English product names unchanged',()=>{
 expect(sentenceCaseTitle('Как Собрать Портфолио Для Яндекса с GigaChat','собрать портфолио для Яндекса с GigaChat')).toBe('Как собрать портфолио для Яндекса с GigaChat');
});
it('adds an appropriate emoji and removes the mechanical final question block',()=>{
 const post=formatPost('Создай Сайт-Портфолио За Час с Codex\n\nПодготовь материалы и опиши задачу.\nВопрос:\nКак быстро создать профессиональное портфолио?','сайт-портфолио с Codex');
 expect(post).toBe('💻 Создай сайт-портфолио за час с Codex\n\nПодготовь материалы и опиши задачу.');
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
