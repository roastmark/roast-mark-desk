import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {writeFile} from 'node:fs/promises';
export class ActionError extends Error {constructor(message,code='NEEDS_INPUT'){super(message);this.code=code;}}
const privateIP=ip=> /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)||ip==='::1'||/^(fc|fd|fe80)/i.test(ip)||ip.startsWith('::ffff:');
export async function publicURL(input){
 const u=new URL(input);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw new ActionError('仅支持无内嵌凭证的 HTTP/HTTPS 链接','INVALID_URL');
 const host=u.hostname.replace(/^\[|\]$/g,'');if(host==='localhost'||privateIP(host))throw new ActionError('采集链接不能指向本机或内网地址','INVALID_URL');
 const ips=isIP(host)?[{address:host}]:await lookup(host,{all:true});if(ips.some(x=>privateIP(x.address)))throw new ActionError('链接解析到了内网地址','INVALID_URL');return u;
}
export async function request(url,options={},allowPrivate=false){
 let target=url;for(let i=0;i<5;i++){
 if(!allowPrivate)await publicURL(target);
 const res=await fetch(target,{...options,redirect:'manual',signal:AbortSignal.timeout(options.timeout||45000)});
 if([301,302,303,307,308].includes(res.status)){const loc=res.headers.get('location');if(!loc)throw new Error('重定向缺少目标地址');target=new URL(loc,target).href;continue;}
 if(!res.ok)throw new Error(`远程服务返回 HTTP ${res.status}`);return res;
 }throw new Error('链接重定向次数过多');
}
export async function limitedBody(res,max=5*1024*1024){let size=0;const parts=[];for await(const part of res.body){size+=part.length;if(size>max){await res.body?.cancel?.().catch(()=>{});throw new ActionError('远程内容超过大小限制','TOO_LARGE');}parts.push(part);}return Buffer.concat(parts);}
export async function download(url,dest,max=300*1024*1024){const r=await request(url,{timeout:120000});const b=await limitedBody(r,max);await writeFile(dest,b);return dest;}
