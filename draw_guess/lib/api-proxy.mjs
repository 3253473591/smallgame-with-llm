import {ProxyAgent} from 'undici';

let routes=new Map();
const agents=new Map();

export function configureApiProxies(config={}){
  const next=new Map();
  for(const [host,proxy] of Object.entries(config)){
    if(!/^[a-z0-9.-]+$/i.test(host)||typeof proxy!=='string')throw new Error('API 代理配置须使用精确域名和代理地址。');
    const url=new URL(proxy);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error('API 代理地址无效。');
    next.set(host.toLowerCase(),url.href);
  }
  routes=next;
}

export function apiProxyFor(url){return routes.get(new URL(url).hostname)||null;}

export function fetchApi(url,options={}){
  const proxy=apiProxyFor(url);
  if(!proxy)return fetch(url,options);
  if(!agents.has(proxy))agents.set(proxy,new ProxyAgent(proxy));
  return fetch(url,{...options,dispatcher:agents.get(proxy)});
}
