/** Telegram offsets are UTF-16, matching JavaScript string indices and length. */
export function postEntities(text:string){const title=text.split('\n',1)[0]?.trimEnd()??'';return title&&title.length<=180?[{type:'bold' as const,offset:0,length:title.length}]:[];}
export function topicImageQuery(text:string):string|undefined{
 if(/портфолио|сайт|codex|веб|web\b/i.test(text))return 'laptop desk';
 if(/исследован|интервью|research|гипотез/i.test(text))return 'meeting discussion';
 if(/метрик|конверси|аналитик|данны|эксперимент/i.test(text))return 'data analysis computer';
 if(/команд|планир|продакт|product|управлен/i.test(text))return 'teamwork meeting';
}
function emojiFor(text:string){if(/портфолио|сайт|codex|веб/i.test(text))return '💻';if(/исследован|интервью|гипотез/i.test(text))return '🔎';if(/метрик|конверси|данны|аналитик|эксперимент/i.test(text))return '📊';return '💡';}
const segmenter=new Intl.Segmenter('ru',{granularity:'grapheme'});
function emojiCluster(value:string){return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value)&&!(/^[©®™]$/.test(value));}
function withoutEmoji(value:string){return [...segmenter.segment(value)].map(({segment})=>emojiCluster(segment)?/\u20e3/u.test(segment)?segment[0]:'' :segment).join('').replace(/[ \t]+\n/g,'\n').replace(/[ \t]{2,}/g,' ');}
export function endingPolicy(revision='',previous?:{conclusion:boolean;question:boolean}){
 const positive='(?:добав[а-яё]*|остав[а-яё]*|напиш[а-яё]*|сформулир[а-яё]*|заверш[а-яё]*|законч[а-яё]*)';
 const allowed=(subject:string,prior=false)=>{if(new RegExp('(?:не\\s+(?:добав[а-яё]*|пиш[а-яё]*|нуж[а-яё]*)|без|убер[а-яё]*|удал[а-яё]*).{0,30}'+subject,'iu').test(revision))return false;return new RegExp(positive+'.{0,60}'+subject,'iu').test(revision)||prior;};
 return {conclusion:allowed('(?:вывод[а-яё]*|заключени[а-яё]*|итог[а-яё]*)',previous?.conclusion),question:allowed('вопрос[а-яё]*',previous?.question)};
}
export function formalHeading(title:string){
 const verbs:Record<string,string>={собери:'соберите',создай:'создайте',используй:'используйте',попробуй:'попробуйте',добавь:'добавьте',сохрани:'сохраните',открой:'откройте',выбери:'выберите',проверь:'проверьте',запусти:'запустите',сделай:'сделайте',подготовь:'подготовьте',начни:'начните'};
 return title.replace(/^\p{L}+/u,word=>{const replacement=verbs[word.toLocaleLowerCase('ru-RU')];return replacement?replacement[0]!.toUpperCase()+replacement.slice(1):word;});
}
export function informalReaderAddress(text:string){
 const prose=text.replace(/«[^»]*»|“[^”]*”|"[^"]*"/g,'');
 return /(?<!\p{L})(?:ты|тебя|тебе|тобой|твой|твоя|твоё|твои|твоего|твоей|твоим|собери|создай|используй|попробуй|добавь|сохрани|открой|выбери|проверь|запусти|сделай|подготовь|начни)(?!\p{L})/iu.test(prose);
}
/** Repair predicates only when the line names exactly one tool, not a compound subject. */
export function toolAgreement(text:string){
 const verbs:Record<string,string>={отвечают:'отвечает',создают:'создаёт',хранят:'хранит',принимают:'принимает',размещают:'размещает',помогают:'помогает',обеспечивают:'обеспечивает',позволяют:'позволяет',организуют:'организует',управляют:'управляет',сохраняют:'сохраняет'};
 return text.replace(/^([ \t]*(?:[-•][ \t]*)?(?:GigaChat(?:[ \t]+API)?|Gradio|Supabase(?:[ \t]*\(PostgreSQL\))?|Render|Codex|LangGraph|LangChain)[ \t]*[—–-][ \t]*)([^\n]*)/gimu,(_whole,prefix:string,body:string)=>{
  const boundary=body.search(/[;,]/),head=boundary<0?body:body.slice(0,boundary),tail=boundary<0?'':body.slice(boundary);
  const fixed=head.replace(/^(\p{L}+)|(?<=\sи\s)(\p{L}+)/gu,(word:string)=>verbs[word.toLocaleLowerCase('ru-RU')]??word);
  return prefix+fixed+tail;
 });
}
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
const sentenceSegmenter=new Intl.Segmenter('ru',{granularity:'sentence'});
function unquotedEnding(text:string){return text.replace(/«[^»]*»|“[^”]*”|"[^"]*"/g,'');}
/** Remove only a trailing question addressed to readers, preserving the substantive paragraph. */
function withoutReaderQuestion(text:string){
 const paragraphs=text.split(/\n[ \t]*\n/),last=paragraphs.at(-1)??'';
 const sentences=[...sentenceSegmenter.segment(last)];let cut=last.length,reader=false;
 for(let i=sentences.length-1;i>=0;i--){
  const sentence=sentences[i]!,prose=unquotedEnding(sentence.segment).trim();
  if(!/\?\s*$/.test(prose))break;
  cut=sentence.index;reader ||= /(?<!\p{L})(?:вы|вам|вас|ваш[а-яё]*|поделитесь|расскажите|замечаете|считаете|думаете|планируете|сталкиваетесь|согласны)(?!\p{L})/iu.test(prose);
 }
 if(reader){const prefix=last.slice(0,cut).trimEnd();paragraphs.pop();if(prefix)paragraphs.push(prefix);}
 return paragraphs.join('\n\n').trim();
}
export function formatPost(text:string,source:string,revision?:string,preference?:{conclusion:boolean;question:boolean}){
 if(/^\s*[\[{]/.test(text))return text.trim();
 const ending=preference??endingPolicy(revision);
 // A model can combine two forbidden service labels into one. Normalize it first.
 text=text.replace(/\n+\s*(?:(?:Вывод|Заключение|Итог)\s*(?:\/|и|&)\s*Вопрос|Вопрос\s*(?:\/|и|&)\s*(?:Вывод|Заключение|Итог))\s*:\s*([^\n]*)/gi,(_all,body:string)=>'\n\n'+(/\?/.test(body)?'Вопрос: ':'Вывод: ')+body);
 text=text.replace(/(?:^|\n+)\s*(?:Последний\s+содержательный\s+пункт|Последний\s+пункт)\s*:[\s\S]*$/i,'').trim();
 text=ending.conclusion?text.replace(/\n+(?:Вывод|Заключение|Итог)\s*:\s*/gi,'\n\n'):text.replace(/\n+(?:Вывод|Заключение|Итог)\s*:[\s\S]*?(?=\n+Вопрос\s*:|$)/i,'');
 text=ending.question?text.replace(/\n+Вопрос\s*:\s*/gi,'\n\n'):text.replace(/\n+Вопрос\s*:\s*[^\n]*(?:\n[^\n]+)?\?\s*$/i,'');
 if(!ending.conclusion)text=text.replace(/\n\s*\n(?:(?:Такой|Этот) подход (?:экономит|сэкономит) (?:ваше )?время и ресурсы|Таким образом[, ]|Подводя итог[, ]|В заключение[, ])[^\n]*\s*$/i,'');
 if(!ending.question)text=withoutReaderQuestion(text);
 const oldTitle=text.split('\n',1)[0]??'';const emoji=[...segmenter.segment(oldTitle)].find(({segment})=>emojiCluster(segment))?.segment;
 const lines=withoutEmoji(text).trim().split('\n');let title=formalHeading(sentenceCaseTitle(lines.shift()?.trim()??'',source));
 title=(emoji??emojiFor(title+' '+source))+' '+title;
 return toolAgreement([title,...lines].join('\n').trim());
}
