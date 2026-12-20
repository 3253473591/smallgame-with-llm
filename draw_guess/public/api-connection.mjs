const official={
  'api.openai.com':['openai','/v1'],
  'api.anthropic.com':['anthropic','/v1'],
  'api.x.ai':['grok','/v1'],
  'generativelanguage.googleapis.com':['gemini','/v1beta/openai'],
  'openrouter.ai':['openrouter','/api/v1'],
  'open.bigmodel.cn':['glm','/api/paas/v4'],
  'api.deepseek.com':['deepseek',''],
  'api.moonshot.ai':['kimi','/v1'],
  'api.moonshot.cn':['kimi','/v1'],
  'maas.qianwenaiapi.com':['qwen','/compatible-mode/v1'],
  'dashscope.aliyuncs.com':['qwen','/compatible-mode/v1'],
  'ark.cn-beijing.volces.com':['doubao','/api/v3']
};

export function inferApiConnection(value){
  const baseUrl=String(value||'').trim().replace(/\/+$/,'');
  try{
    const url=new URL(baseUrl),known=official[url.hostname];
    if(url.username||url.password||url.search||url.hash)return {baseUrl,provider:'compatible'};
    const protocol=/\/(chat\/completions|messages|responses|models)$/.exec(url.pathname)?.[1];
    if(protocol)url.pathname=url.pathname.slice(0,-protocol.length-1)||'/';
    if(known&&url.pathname==='/')url.pathname=known[1]||'/';
    if(url.hostname==='generativelanguage.googleapis.com'&&/^\/v1(?:beta)?$/.test(url.pathname))url.pathname+='/openai';
    const provider=protocol==='chat/completions'?'compatible':protocol==='messages'?'anthropic':protocol==='responses'?(known?.[0]==='grok'?'grok':'openai'):known?.[0]||'compatible';
    return {baseUrl:url.href.replace(/\/+$/,''),provider};
  }catch{return {baseUrl,provider:'compatible'};}
}
