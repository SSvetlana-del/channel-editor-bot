export function isImageReplacementRequest(text:string){
 return /картин|изображ|фото|иллюстрац/iu.test(text)&&/най[дт]|подбер|подобр|замен|помен|друг[а-яё]+|нов[а-яё]+/iu.test(text)&&!/(?:перепиш|сократ|перефраз|заголов|абзац|измени\s+текст)/iu.test(text);
}
/** Identify the original Commons file, independent of thumbnail width or encoding. */
export function imageIdentity(value:string){
 try{const u=new URL(value);if(/(?:^|\.)wikimedia\.org$/.test(u.hostname)){const thumb=/\/thumb\/[^/]+\/[^/]+\/([^/]+)/.exec(u.pathname);return decodeURIComponent(thumb?.[1]??u.pathname.split('/').at(-1)??'').toLowerCase();}u.hash='';return u.href;}catch{return value;}
}
