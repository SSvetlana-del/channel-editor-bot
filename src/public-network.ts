import {lookup} from 'node:dns/promises';
import {BlockList,isIP,type LookupFunction} from 'node:net';
import {Agent} from 'undici';

const blocked=new BlockList();
for(const [address,prefix] of [
 ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
 ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
 ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
 ['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4],
] as const)blocked.addSubnet(address,prefix,'ipv4');
const globalV6=new BlockList();globalV6.addSubnet('2000::',3,'ipv6');
for(const [address,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3ffe::',16],['3fff::',20]] as const)blocked.addSubnet(address,prefix,'ipv6');

export function isPrivate(address:string){
 const family=isIP(address);
 if(family===4)return blocked.check(address,'ipv4');
 if(family===6)return !globalV6.check(address,'ipv6')||blocked.check(address,'ipv6');
 return true;
}

async function publicAddresses(host:string,family?:number){
 const addresses=await lookup(host,{all:true,verbatim:true,...(family===4||family===6?{family}:{})});
 if(!addresses.length||addresses.some(ip=>isPrivate(ip.address)))throw Error('Private URL');
 return addresses;
}

export async function publicURL(raw:string){
 const url=new URL(raw);
 if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443')throw Error('Unsupported URL');
 const host=url.hostname.replace(/^\[|\]$/g,'');
 if(host==='localhost'||host.endsWith('.local'))throw Error('Private URL');
 if(isIP(host)){if(isPrivate(host))throw Error('Private URL');}
 else await publicAddresses(host);
 return url;
}

// Validate the DNS answer actually passed to the socket, not only a preflight
// lookup. Otherwise a domain can switch from a public IP to an internal IP.
export const publicLookup:LookupFunction=(host,options,callback)=>{
 const family=options.family==='IPv4'?4:options.family==='IPv6'?6:options.family;
 void publicAddresses(host,family).then(addresses=>{
  if(options.all)callback(null,addresses);
  else callback(null,addresses[0]!.address,addresses[0]!.family);
 },()=>callback(Object.assign(Error('Private or unavailable URL'),{code:'EACCES'}),[]));
};

// Untrusted article/image destinations must use the guarded direct connector.
// An environment proxy can resolve a different destination beyond this guard.
// Fixed official API and search endpoints retain their separate proxy support.
export const publicDispatcher=new Agent({connect:{lookup:publicLookup,timeout:8000}});
