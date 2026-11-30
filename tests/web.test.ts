import {it,expect} from 'vitest';
import {isPrivate,urls} from '../src/web.js';
import {caption} from '../src/telegram.js';
it.each(['127.0.0.1','10.0.0.2','169.254.169.254','172.20.0.1','192.168.0.2','100.64.0.1','::1','::ffff:127.0.0.1','fc00::1','fe80::1'])('blocks internal address %s',ip=>expect(isPrivate(ip)).toBe(true));
it('keeps public URLs bounded and removes trailing punctuation',()=>{expect(urls('Ссылка https://example.org/a, затем https://example.org/a и https://example.org/b.')).toEqual(['https://example.org/a','https://example.org/b']);});
it('includes the image attribution in the actual published caption and enforces Telegram length',()=>{expect(caption('Пост',{value:'photo',credit:'Автор · CC BY 4.0'})).toContain('Автор · CC BY 4.0');expect(()=>caption('x'.repeat(1020),{value:'photo',credit:'long credit'})).toThrow();});
