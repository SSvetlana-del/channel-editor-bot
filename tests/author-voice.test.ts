import {it,expect} from 'vitest';
import {hasAuthorVoice,instructionLeak,AUTHOR_VOICE} from '../src/author-voice.js';
it.each(['Делюсь своим подходом к портфолио.','Для меня важно объяснить роль инструментов.','Я смотрю на задачу как продакт.','Люблю разбирать такие задачи.','Собрала первую версию.'])('recognizes author voice in %s',text=>expect(hasAuthorVoice(text)).toBe(true));
it.each(['Codex предлагает быстрый и простой способ создания сайта.','Вам понадобятся следующие инструменты.','В источнике написано «Я собрала сайт за час».'])('does not count impersonal copy or quoted third-party experience as author voice',text=>expect(hasAuthorVoice(text)).toBe(false));
it('detects the reported instruction leak without forbidding quoted discussion of the phrase',()=>{
 expect(instructionLeak('Последний содержательный пункт: используйте инструменты.')).toBe(true);expect(instructionLeak('Разбираю фразу «Последний содержательный пункт:» в работе бота.')).toBe(false);
});
it('sets the author persona without authorizing fabricated experience or results',()=>{
 expect(AUTHOR_VOICE).toContain('Светлана, продакт-менеджер');expect(AUTHOR_VOICE).toContain('только при подтверждении в исходниках');expect(AUTHOR_VOICE).toContain('Пересланная чужая история');
});
it.each(['Возвращаюсь к идее портфолио.','Использую этот подход как отправную точку.','Готовлю структуру следующего поста.','Решила начать со структуры.'])('recognizes more natural personal phrasing: %s',text=>expect(hasAuthorVoice(text)).toBe(true));
