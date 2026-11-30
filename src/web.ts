import {lookup} from 'node:dns/promises';
import {fetch,EnvHttpProxyAgent} from 'undici';
import {load} from 'cheerio';
import type {Photo,SourceItem} from './types.js';
const dispatcher=process.env.HTTPS_PROXY||process.env.HTTP_PROXY?new EnvHttpProxyAgent():undefined;
export function isPrivate(address:string){
 if(address.includes(':'))return /^::|^f[cd]|^fe[89ab]/i.test(address);
 const [a,b]=address.split('.').map(Number);return a===0||a===10||a===127||a===169&&b===254||a===172&&b!>=16&&b!<=31||a===192&&b===168||a===100&&b!>=64&&b!<=127||a!>=224;
}
async function publicURL(raw:string){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')throw Error('Unsupported URL');const host=u.hostname.replace(/^\[|\]$/g,'');if(host==='localhost'||host.endsWith('.local'))throw Error('Private URL');const ips=await lookup(host,{all:true});if(!ips.length||ips.some(i=>isPrivate(i.address)))throw Error('Private URL');return u;}
export async function readArticle(url:string){
 const signal=AbortSignal.timeout(10000);let current=url;
 for(let n=0;n<4;n++){
  const checked=await publicURL(current);const r=await fetch(checked,{redirect:'manual',signal,dispatcher,headers:{'User-Agent':'ProductDraftEditor/1.0'}});
  if([301,302,303,307,308].includes(r.status)){const next=r.headers.get('location');await r.body?.cancel();if(!next)throw Error('Invalid redirect');current=new URL(next,checked).href;continue;}
  if(!r.ok||!r.body||!/^text\/(?:html|plain)/i.test(r.headers.get('content-type')??'')){await r.body?.cancel();throw Error('Unreadable source');}
  if(Number(r.headers.get('content-length')??0)>1000000){await r.body.cancel();throw Error('Source too large');}
  const reader=r.body.getReader();let length=0;const parts:Uint8Array[]=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>1000000)throw Error('Source too large');parts.push(value);}}finally{await reader.cancel();}
  const $=load(Buffer.concat(parts).toString('utf8'));$('script,style,nav,footer,header,aside,form').remove();
  const root=$('article').first().length?$('article').first():$('main').first().length?$('main').first():$('body');
  const text=root.text().replace(/\s+/g,' ').trim();if(text.length<60)throw Error('No article text');return text.slice(0,2500);
 }
 throw Error('Too many redirects');
}
export function urls(text:string){return [...new Set((text.match(/https:\/\/[^\s<>]+/g)??[]).map(s=>s.replace(/[.,!?;:)\]]+$/,'')))].slice(0,3);}
export async function enrich(items:SourceItem[]){
 let remaining=3;const notes:string[]=[];
 const result=await Promise.all(items.map(async item=>{
  const links=urls(item.text).filter(url=>!item.links?.some(l=>l.url===url)).slice(0,remaining);remaining-=links.length;
  const read=await Promise.all(links.map(async url=>{try{return {url,text:await readArticle(url)};}catch{notes.push('Не удалось прочитать ссылку: '+url);return null;}}));
  return {...item,links:[...(item.links??[]),...read.filter((l):l is {url:string;text:string}=>l!==null)]};
 }));return {items:result,notes};
}
export async function illustration(query:string):Promise<Photo|undefined>{
 if(!query.trim())return;
 try{
  const url='https://commons.wikimedia.org/w/api.php?'+new URLSearchParams({action:'query',format:'json',generator:'search',gsrsearch:query,gsrnamespace:'6',gsrlimit:'5',prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'1200'});
  const r=await fetch(url,{signal:AbortSignal.timeout(8000),dispatcher});if(!r.ok)return;
  const data=await r.json() as {query?:{pages?:Record<string,{imageinfo?:{thumburl?:string;url?:string;descriptionurl?:string;mime?:string;extmetadata?:Record<string,{value?:string}>}[]}>}};
  for(const p of Object.values(data.query?.pages??{})){
   const i=p.imageinfo?.[0],m=i?.extmetadata;if(!i||!['image/jpeg','image/png'].includes(i.mime??''))continue;
   const license=load(m?.LicenseShortName?.value??'').text();if(!/^(CC0|CC BY|Public domain)/i.test(license))continue;
   const image=new URL(i.thumburl??i.url??'https://invalid/'),source=new URL(i.descriptionurl??'https://invalid/');
   if(image.protocol!=='https:'||image.hostname!=='upload.wikimedia.org'||source.protocol!=='https:'||source.hostname!=='commons.wikimedia.org')continue;
   const author=load(m?.Artist?.value??m?.Credit?.value??'Wikimedia Commons').text().replace(/\s+/g,' ').slice(0,60);
   const credit=`Иллюстрация: ${author} · ${license.slice(0,35)}\n${source.href}`;if(credit.length>260)continue;
   return {value:image.href,credit};
  }
 }catch{/* The draft can be reviewed and published as text. */}
}
