import {lookup} from 'node:dns/promises';
import {fetch,EnvHttpProxyAgent} from 'undici';
import {imageIdentity} from './image-request.js';
import {load} from 'cheerio';
import type {Photo,SourceItem} from './types.js';
const dispatcher=process.env.HTTPS_PROXY||process.env.HTTP_PROXY?new EnvHttpProxyAgent():undefined;
const IMAGE_HOSTS=new Set(['upload.wikimedia.org','thumb.wikimedia.org']);
const USER_AGENT='ProductDraftEditor/1.0 (https://github.com/SSvetlana-del/channel-editor-bot)';
export class PhotoDownloadError extends Error {constructor(){super('Could not download illustration');}}
export interface PhotoFile {bytes:Uint8Array;contentType:string}
const photoCache=new Map<string,{file:PhotoFile;expires:number}>();
export async function downloadPhoto(raw:string,timeoutMs=10000):Promise<PhotoFile>{
 const cached=photoCache.get(raw);if(cached&&cached.expires>Date.now())return cached.file;
 try{
  const signal=AbortSignal.timeout(timeoutMs);let current=raw;
  for(let n=0;n<4;n++){
   const url=await publicURL(current);if(!IMAGE_HOSTS.has(url.hostname))throw new PhotoDownloadError();
   const r=await fetch(url,{redirect:'manual',signal,dispatcher,headers:{'User-Agent':USER_AGENT}});
   if([301,302,303,307,308].includes(r.status)){const next=r.headers.get('location');await r.body?.cancel();if(!next)throw new PhotoDownloadError();current=new URL(next,url).href;continue;}
   const type=(r.headers.get('content-type')??'').split(';')[0]!;
   if(!r.ok||!r.body||!['image/jpeg','image/png'].includes(type)||Number(r.headers.get('content-length')??0)>8000000){await r.body?.cancel();throw new PhotoDownloadError();}
   const reader=r.body.getReader(),parts:Uint8Array[]=[];let size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8000000)throw new PhotoDownloadError();parts.push(value);}}finally{await reader.cancel();}
   const bytes=Buffer.concat(parts);if(!bytes.length)throw new PhotoDownloadError();
   const file={bytes,contentType:type};for(const [key,item] of photoCache)if(item.expires<Date.now())photoCache.delete(key);
   if(photoCache.size>=2)photoCache.delete(photoCache.keys().next().value!);
   photoCache.set(raw,{file,expires:Date.now()+60000});return file;
  }
 }catch{throw new PhotoDownloadError();}
 throw new PhotoDownloadError();
}
export function isPrivate(address:string){
 if(address.includes(':'))return /^::|^f[cd]|^fe[89ab]/i.test(address);
 const [a,b]=address.split('.').map(Number);return a===0||a===10||a===127||a===169&&b===254||a===172&&b!>=16&&b!<=31||a===192&&b===168||a===100&&b!>=64&&b!<=127||a!>=224;
}
export async function publicURL(raw:string){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')throw Error('Unsupported URL');const host=u.hostname.replace(/^\[|\]$/g,'');if(host==='localhost'||host.endsWith('.local'))throw Error('Private URL');const ips=await lookup(host,{all:true});if(!ips.length||ips.some(i=>isPrivate(i.address)))throw Error('Private URL');return u;}
export async function readArticleRecord(url:string){
 const signal=AbortSignal.timeout(10000);let current=url;
 for(let n=0;n<4;n++){
  const checked=await publicURL(current);const r=await fetch(checked,{redirect:'manual',signal,dispatcher,headers:{'User-Agent':'ProductDraftEditor/1.0'}});
  if([301,302,303,307,308].includes(r.status)){const next=r.headers.get('location');await r.body?.cancel();if(!next)throw Error('Invalid redirect');current=new URL(next,checked).href;continue;}
  if(!r.ok){await r.body?.cancel();throw Error('HTTP_'+r.status);}
  if(!r.body||!/^text\/(?:html|plain)/i.test(r.headers.get('content-type')??'')){await r.body?.cancel();throw Error('CONTENT_TYPE');}
  if(Number(r.headers.get('content-length')??0)>1000000){await r.body.cancel();throw Error('Source too large');}
  const reader=r.body.getReader();let length=0;const parts:Uint8Array[]=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>1000000)throw Error('Source too large');parts.push(value);}}finally{await reader.cancel();}
  const $=load(Buffer.concat(parts).toString('utf8'));
  // Brave's outbound link page is a confirmation screen, never a factual source.
  if(checked.hostname==='search.brave.com'&&checked.pathname.startsWith('/go/')){
   const targets=[...new Set($('a[href^="https://"]').map((_i,a)=>$(a).attr('href')!).get())].filter(raw=>new URL(raw).hostname!=='search.brave.com');
   if(targets.length!==1)throw Error('Ambiguous search redirect');current=targets[0]!;continue;
  }
  const title=($('meta[property="og:title"]').attr('content')??$('title').text()).replace(/\s+/g,' ').trim().slice(0,200);
  const rawDate=$('meta[property="article:published_time"]').attr('content')??$('meta[name="date"]').attr('content')??$('time[datetime]').first().attr('datetime');
  const parsedDate=rawDate?Date.parse(rawDate):NaN;const publishedAt=Number.isFinite(parsedDate)?new Date(parsedDate).toISOString():undefined;
  $('script,style,nav,footer,header,aside,form').remove();
  const root=$('article').first().length?$('article').first():$('main').first().length?$('main').first():$('body');
  const text=root.text().replace(/\s+/g,' ').trim();if(text.length<60)throw Error('No article text');return {url:checked.href,title,text:text.slice(0,6000),publishedAt};
 }
 throw Error('Too many redirects');
}
export async function readArticle(url:string){return (await readArticleRecord(url)).text.slice(0,2500);}
export function urls(text:string){return [...new Set((text.match(/https:\/\/[^\s<>]+/g)??[]).map(s=>s.replace(/[.,!?;:)\]]+$/,'')))].slice(0,3);}
export async function enrich(items:SourceItem[]){
 let remaining=3;const notes:string[]=[];
 const result=await Promise.all(items.map(async item=>{
  const links=urls(item.text).filter(url=>!item.links?.some(l=>l.url===url)).slice(0,remaining);remaining-=links.length;
  const read=await Promise.all(links.map(async url=>{try{return {url,text:await readArticle(url)};}catch{notes.push('Не удалось прочитать ссылку: '+url);return null;}}));
  return {...item,links:[...(item.links??[]),...read.filter((l):l is {url:string;text:string}=>l!==null)]};
 }));return {items:result,notes};
}
export async function illustration(query:string,excluded:string[]=[]):Promise<Photo|undefined>{
 if(!query.trim())return;
 try{
  const url='https://commons.wikimedia.org/w/api.php?'+new URLSearchParams({action:'query',format:'json',generator:'search',gsrsearch:query,gsrnamespace:'6',gsrlimit:'10',prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'1200'});
  const deadline=Date.now()+18000;
  const r=await fetch(url,{signal:AbortSignal.timeout(8000),dispatcher,headers:{'User-Agent':USER_AGENT}});if(!r.ok)return;
  const data=await r.json() as {query?:{pages?:Record<string,{pageid?:number;index?:number;imageinfo?:{thumburl?:string;url?:string;descriptionurl?:string;mime?:string;extmetadata?:Record<string,{value?:string}>}[]}>}};
  let attempts=0;
  for(const p of Object.values(data.query?.pages??{}).sort((a,b)=>(a.index??99)-(b.index??99))){
   const i=p.imageinfo?.[0],m=i?.extmetadata;if(!i||!['image/jpeg','image/png'].includes(i.mime??''))continue;
   const license=load(m?.LicenseShortName?.value??'').text().trim();if(!/^(?:CC0(?:\s+1\.0)?|Public domain)$/i.test(license))continue;
   const image=new URL(i.thumburl??i.url??'https://invalid/'),source=new URL(i.descriptionurl??'https://invalid/');
   if(image.protocol!=='https:'||!IMAGE_HOSTS.has(image.hostname)||source.protocol!=='https:'||source.hostname!=='commons.wikimedia.org')continue;
   for(const param of ['utm_source','utm_campaign','utm_content'])image.searchParams.delete(param);
   if(excluded.some(old=>imageIdentity(old)===imageIdentity(image.href)))continue;
   const author=load(m?.Artist?.value??m?.Credit?.value??'Wikimedia Commons').text().replace(/\s+/g,' ').trim();if(author.length>160)continue;
   const sourceLink=p.pageid&&Number.isSafeInteger(p.pageid)&&p.pageid>0?`https://commons.wikimedia.org/?curid=${p.pageid}`:source.href;
   const credit=`Иллюстрация: ${author} · ${license}\n${sourceLink}`;if(credit.length>300)continue;
   if(attempts++>=2||deadline-Date.now()<500)break;
   try{await downloadPhoto(image.href,Math.min(10000,deadline-Date.now()));}catch{continue;}
   return {value:image.href,credit,attributionOptional:true};
  }
 }catch{/* The draft can be reviewed and published as text. */}
}
