import type {Photo} from './types.js';
/** Also recognize CC0 images saved before the explicit license flag existed. */
export function attributionRequired(photo:Photo){return Boolean(photo.credit)&&!photo.attributionOptional&&!/·\s*(?:CC0(?:\s+1\.0)?|Public domain)\s*(?:\n|$)/i.test(photo.credit??'');}
