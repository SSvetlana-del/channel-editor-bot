import {it,expect,vi,beforeEach} from 'vitest';
const f=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('undici',async original=>({...await original<typeof import('undici')>(),fetch:f.fetch,EnvHttpProxyAgent:class{}}));
vi.mock('node:dns/promises',()=>({lookup:vi.fn(async()=>[{address:'1.1.1.1',family:4}])}));
import {illustration,downloadPhoto,PhotoDownloadError} from '../src/web.js';
const picture=(name:string)=>`https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}.jpg/1280px-${name}.jpg`;
function metadata(name:string,license='CC0',host?:string){return Response.json({query:{pages:{123:{pageid:123,index:1,imageinfo:[{mime:'image/jpeg',thumburl:host??picture(name),descriptionurl:'https://commons.wikimedia.org/wiki/File:'+name+'.jpg',extmetadata:{LicenseShortName:{value:license},Artist:{value:'<a>Author &amp; Team</a>'}}}]}}}});}
const jpeg=()=>new Response(new Uint8Array([255,216,255,217]),{headers:{'content-type':'image/jpeg'}});
beforeEach(()=>vi.resetAllMocks());
it('accepts the current Wikimedia thumbnail host and actually downloads the licensed image',async()=>{
 f.fetch.mockResolvedValueOnce(metadata('working')).mockResolvedValueOnce(jpeg());const photo=await illustration('laptop computer');
 expect(photo?.value).toBe(picture('working'));expect(photo?.credit).toContain('Author & Team · CC0');expect(photo?.credit).toContain('https://commons.wikimedia.org/?curid=123');expect(f.fetch).toHaveBeenCalledTimes(2);expect(f.fetch.mock.calls[0]?.[1].headers['User-Agent']).toContain('ProductDraftEditor');
 const file=await downloadPhoto(photo!.value);expect(file.contentType).toBe('image/jpeg');expect(file.bytes.byteLength).toBe(4);expect(f.fetch).toHaveBeenCalledTimes(2);
});
it('rejects noncommercial licenses and untrusted image hosts before downloading',async()=>{
 f.fetch.mockResolvedValueOnce(metadata('nc','CC BY-NC 4.0'));expect(await illustration('query')).toBeUndefined();expect(f.fetch).toHaveBeenCalledTimes(1);
 f.fetch.mockResolvedValueOnce(metadata('unsafe','CC0 1.0','https://evil.example/pixel.png'));expect(await illustration('query')).toBeUndefined();expect(f.fetch).toHaveBeenCalledTimes(2);
});
it('does not treat HTML or an oversized response as a downloadable photo',async()=>{
 f.fetch.mockResolvedValueOnce(new Response('<html>blocked</html>',{headers:{'content-type':'text/html'}}));await expect(downloadPhoto(picture('html'))).rejects.toBeInstanceOf(PhotoDownloadError);
 f.fetch.mockResolvedValueOnce(new Response('large',{headers:{'content-type':'image/jpeg','content-length':'9000000'}}));await expect(downloadPhoto(picture('large'))).rejects.toBeInstanceOf(PhotoDownloadError);
});
it('rejects redirects away from the image host allowlist',async()=>{
 f.fetch.mockResolvedValueOnce(new Response(null,{status:302,headers:{location:'https://other.example/photo.jpg'}}));await expect(downloadPhoto(picture('redirect'))).rejects.toBeInstanceOf(PhotoDownloadError);expect(f.fetch).toHaveBeenCalledTimes(1);
});
it('does not select images requiring attribution for a caption without source text',async()=>{
 f.fetch.mockResolvedValueOnce(metadata('attribution','CC BY-SA 4.0'));expect(await illustration('query')).toBeUndefined();expect(f.fetch).toHaveBeenCalledTimes(1);
});
it('excludes the current Commons image before downloading it, regardless of thumbnail width',async()=>{
 f.fetch.mockResolvedValueOnce(metadata('excluded'));expect(await illustration('laptop',[picture('excluded').replace('1280px','1200px')])).toBeUndefined();expect(f.fetch).toHaveBeenCalledTimes(1);
});
