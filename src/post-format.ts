/** Telegram offsets are UTF-16, matching JavaScript string indices and length. */
export function postEntities(text:string){const title=text.split('\n',1)[0]?.trimEnd()??'';return title&&title.length<=180?[{type:'bold' as const,offset:0,length:title.length}]:[];}
export function topicImageQuery(text:string):string|undefined{
 if(/портфолио|сайт|codex|веб|web\b/i.test(text))return 'laptop desk';
 if(/исследован|интервью|research|гипотез/i.test(text))return 'meeting discussion';
 if(/метрик|конверси|аналитик|данны|эксперимент/i.test(text))return 'data analysis computer';
 if(/команд|планир|продакт|product|управлен/i.test(text))return 'teamwork meeting';
}
function emojiFor(text:string){if(/портфолио|сайт|codex|веб/i.test(text))return '💻';if(/исследован|интервью|гипотез/i.test(text))return '🔎';if(/метрик|конверси|данны|аналитик|эксперимент/i.test(text))return '📊';return '💡';}
/** Correct obvious Russian Title Case while retaining names supplied in the sources. */
export function sentenceCaseTitle(title:string,source:string){
 const words=[...title.matchAll(/\p{L}+/gu)];const russian=words.filter(w=>/^[\p{Script=Cyrillic}]+$/u.test(w[0]));
 const titled=russian.filter(w=>/^\p{Lu}\p{Ll}+$/u.test(w[0]));
 if(titled.length>=3&&titled.length/russian.length>=0.6){
  const protectedNames=new Set(source.match(/\p{Lu}\p{Ll}+/gu)??[]),first=words[0]?.index;
  title=title.replace(/\p{L}+/gu,(word:string,offset:number)=>offset!==first&&/^[\p{Script=Cyrillic}]+$/u.test(word)&&/^\p{Lu}\p{Ll}+$/u.test(word)&&!protectedNames.has(word)?word.toLocaleLowerCase('ru-RU'):word);
 }
 return title.replace(/\p{L}/u,letter=>/\p{Script=Cyrillic}/u.test(letter)?letter.toLocaleUpperCase('ru-RU'):letter);
}
export function formatPost(text:string,source:string){
 if(/^\s*[\[{]/.test(text))return text.trim();
 // Remove only the mechanical appended “Вопрос:” block; legitimate questions remain.
 text=text.replace(/\n+Вопрос\s*:\s*[^\n]*(?:\n[^\n]+)?\?\s*$/i,'').trim();
 const lines=text.split('\n');let title=sentenceCaseTitle(lines.shift()?.trim()??'',source);
 if(!/\p{Extended_Pictographic}/u.test(title))title=emojiFor(title+' '+source)+' '+title;
 return [title,...lines].join('\n').trim();
}
