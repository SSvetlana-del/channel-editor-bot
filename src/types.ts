export interface SourceItem {id:number;text:string;photo?:string;origin?:string;links?:{url:string;text:string}[]}
export interface Channel {id:number;title:string;username?:string}
export interface Photo {value:string;credit?:string}
export type DraftState='collecting'|'generating'|'ready'|'scheduled'|'publishing'|'published'|'uncertain'|'failed';
export interface Draft {id:string;owner:number;createdAt:number;updatedAt:number;version:number;state:DraftState;items:SourceItem[];text?:string;photo?:Photo;suppressPhoto?:boolean;channel?:Channel;publishAt?:number;scheduleToken?:string;messageId?:number;error?:string;errorDiagnostics?:import('./errors.js').FailureDiagnostics;lastInput?:number}
export interface Profile {active?:string;drafts:string[];style:string;channel?:Channel;handledInputs?:number[];input?:{kind:'edit'|'style'|'schedule';draft?:string;version?:number}}
export interface TelegramUser {id:number;username?:string}
export interface Message {message_id:number;chat:{id:number;type:string};from?:TelegramUser;text?:string;caption?:string;entities?:{type:string;url?:string}[];caption_entities?:{type:string;url?:string}[];photo?:{file_id:string;width:number;height:number}[];voice?:unknown;forward_origin?:{type:string;chat?:{id:number;username?:string;title?:string};message_id?:number}}
export interface Update {update_id:number;message?:Message;callback_query?:{id:string;from:TelegramUser;data?:string;message?:Message}}
export type Work={type:'drain';owner:number;nonce:string}|{type:'publish';id:string;version:number;token:string};
export const LEGACY_DEFAULT_STYLE='Канал продакт-менеджера. Пиши по-русски, ясно и конкретно: содержательный заголовок, короткие абзацы, практический вывод или вопрос. Без канцелярита, рекламных клише и лишних эмодзи. Не добавляй хэштеги без просьбы. Не придумывай личный опыт автора, результаты, метрики, цитаты и ссылки.';
export const DEFAULT_STYLE='Канал продакт-менеджера. Пиши по-русски, ясно и конкретно. Первая строка — содержательный заголовок с обычным регистром: с большой буквы первое слово и имена собственные. Короткие абзацы, один-два уместных эмодзи, практический вывод. Завершай по существу, без шаблонного вопроса аудитории и служебного «Вопрос:». Без канцелярита и рекламных клише. Не добавляй хэштеги без просьбы. Не придумывай личный опыт автора, результаты, метрики, цитаты и ссылки.';
