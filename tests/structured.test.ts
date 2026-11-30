import {it,expect,vi} from 'vitest';
import {z} from 'zod';
import {runStructured,parseStructured} from '../src/structured.js';
it('repairs the actual bad reply once without inventing missing decisions',async()=>{
 const request=vi.fn().mockResolvedValueOnce({value:{grounded:'perhaps'}}).mockResolvedValueOnce({value:{grounded:false}});
 expect(await runStructured(z.object({grounded:z.boolean()}),request)).toEqual({grounded:false});expect(request.mock.calls[1]?.[0]).toMatchObject({previous:expect.stringContaining('perhaps'),issues:[{path:'grounded',code:'invalid_type'}]});
});
it('does not accept multiple ambiguous JSON objects or a truncated response',async()=>{
 expect(()=>parseStructured('{"grounded":true} {"grounded":false}')).toThrow();const request=vi.fn().mockResolvedValue({value:'{"grounded":',finishReason:'length'});await expect(runStructured(z.object({grounded:z.boolean()}),request)).rejects.toMatchObject({code:'GIGA_INVALID_JSON_FACT_CHECK'});expect(request).toHaveBeenCalledTimes(2);
});
