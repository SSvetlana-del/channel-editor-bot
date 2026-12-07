import {it,expect,vi,beforeEach} from 'vitest';
import {fetch} from 'undici';
const f=vi.hoisted(()=>({lookup:vi.fn()}));
vi.mock('node:dns/promises',()=>({lookup:f.lookup}));
import {publicURL,publicDispatcher,isPrivate} from '../src/public-network.js';

beforeEach(()=>vi.resetAllMocks());

it('blocks DNS rebinding at the actual socket after a successful public preflight',async()=>{
 f.lookup.mockResolvedValueOnce([{address:'1.1.1.1',family:4}]).mockResolvedValue([{address:'127.0.0.1',family:4}]);
 const url=await publicURL('https://rebinding.example/article');
 await expect(fetch(url,{dispatcher:publicDispatcher,signal:AbortSignal.timeout(2000)})).rejects.toMatchObject({cause:{code:'EACCES'}});
 expect(f.lookup.mock.calls.length).toBeGreaterThanOrEqual(2);
});

it.each(['0.0.0.0','10.0.0.1','169.254.169.254','198.18.0.1','192.0.2.1','203.0.113.1','255.255.255.255',
 '::','::1','::ffff:10.0.0.1','64:ff9b::a00:1','fc00::1','fe80::1','ff02::1','2001:db8::1','2002:a00:1::1','3fff::1'])('rejects non-public literal %s',async address=>{
 expect(isPrivate(address)).toBe(true);
 await expect(publicURL(`https://${address.includes(':')?'['+address+']':address}/`)).rejects.toThrow('Private');
 expect(f.lookup).not.toHaveBeenCalled();
});

it.each(['1.1.1.1','8.8.8.8','93.184.216.34','2606:4700:4700::1111','2001:4860:4860::8888'])('allows public address %s',address=>expect(isPrivate(address)).toBe(false));

it('rejects an entire DNS answer if any address is internal',async()=>{
 f.lookup.mockResolvedValue([{address:'1.1.1.1',family:4},{address:'10.0.0.1',family:4}]);
 await expect(publicURL('https://mixed.example/')).rejects.toThrow('Private');
});

it.each(['http://example.org','https://user:password@example.org','https://example.org:8443'])('rejects unsupported URL %s',async url=>{
 await expect(publicURL(url)).rejects.toThrow('Unsupported');expect(f.lookup).not.toHaveBeenCalled();
});
