import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {it,expect,vi} from 'vitest';
function page(ok:boolean,reply:unknown){
 const script=readFileSync(new URL('../public/setup.html',import.meta.url),'utf8').match(/<script>([\s\S]*?)<\/script>/)![1]!;
 let submit:(e:{preventDefault():void})=>Promise<void>=async()=>{};
 const button={disabled:false},result={textContent:''},secret={value:' '+ 's'.repeat(48)+' '};
 const elements:Record<string,unknown>={'button':button,'#result':result,'#secret':secret,'form':{addEventListener(_name:string,handler:typeof submit){submit=handler;}}};
 const fetch=vi.fn(async()=>({ok,json:async()=>reply}));
 runInNewContext(script,{document:{querySelector:(name:string)=>elements[name]},fetch});
 return {run:()=>submit({preventDefault(){}}),button,result,secret,fetch};
}
it('renders the safe configuration message and diagnostic code from the actual setup page script',async()=>{
 const p=page(false,{error:'Проверьте QSTASH_TOKEN.',code:'CONFIG_INVALID'});await p.run();
 expect(p.result.textContent).toBe('Проверьте QSTASH_TOKEN.\nКод: CONFIG_INVALID');expect(p.button.disabled).toBe(false);expect(p.result.textContent).not.toContain('s'.repeat(48));
});
it('trims copied secret whitespace in the request without adding it to the URL',async()=>{
 const p=page(false,{error:'Ошибка',code:'CONFIG_INVALID'});await p.run();
 expect(p.fetch).toHaveBeenCalledWith('/api/setup',expect.objectContaining({method:'POST',headers:{'x-setup-secret':'s'.repeat(48)}}));
});
it('clears the secret after successful setup and shows the connected bot username',async()=>{
 const p=page(true,{username:'product_draft_editor_bot'});await p.run();expect(p.secret.value).toBe('');expect(p.result.textContent).toContain('@product_draft_editor_bot');expect(p.button.disabled).toBe(false);
});
