import {it,expect} from 'vitest';
import {welcome,BOT_NAME,BOT_DESCRIPTION,BOT_SHORT_DESCRIPTION} from '../src/onboarding.js';
it('explains materials, formats, edits and publication with the chosen neutral name',()=>{
 const text=welcome(false);expect(text).toContain('ПостМастер');expect(text).toContain('авторский от первого лица');expect(text).toContain('скопировать');expect(text).toContain('две успешные генерации');expect(text).toContain('Пересборка и правки текста');expect(text).not.toContain('продакт');expect(text.length).toBeLessThan(4096);
});
it('shows the unlimited status only to the verified owner',()=>{expect(welcome(true)).toContain('лимита генераций нет');expect(welcome(true)).not.toContain('две успешные генерации');expect(welcome(false)).not.toContain('лимита генераций нет');});
it('keeps Telegram presentation fields within API limits',()=>{expect(BOT_NAME.length).toBeLessThanOrEqual(64);expect(BOT_DESCRIPTION.length).toBeLessThanOrEqual(512);expect(BOT_SHORT_DESCRIPTION.length).toBeLessThanOrEqual(120);});
