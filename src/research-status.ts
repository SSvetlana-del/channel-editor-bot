import type {ResearchResult} from './types.js';
export function researchStatus(result?:ResearchResult){
 if(!result)return 'Исследование: диагностика пока не сохранена. Повторите поиск в разделе «Источники».';
 const d=result.diagnostics,lines=[`Прочитано источников: ${result.sources.length}`,`Проверка: ${result.searchedAt.slice(0,19)}`];
 if(d){
  const groups=new Map<string,number>();for(const p of d.providers){const key=p.name+': '+p.status;groups.set(key,(groups.get(key)??0)+1);}
  lines.push('Поиск: '+[...groups].map(([key,n])=>key+(n>1?' ×'+n:'')).join('; '),`Кандидатов: ${d.candidates}; прочитано: ${d.read}; из ваших ссылок: ${d.provided}`);
  if(Object.keys(d.rejected).length)lines.push('Не прочитаны или отклонены: '+Object.entries(d.rejected).map(([code,n])=>code+' ×'+n).join('; '));
 }
 return lines.join('\n');
}
