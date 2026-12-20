import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import net from 'node:net';
import http from 'node:http';

test('fresh install supports one shared key, per-player overrides, endpoint isolation and clearing', {timeout:60000}, async()=>{
  const data=await mkdtemp(join(tmpdir(),'draw-guess-public-test-'));
  const portServer=net.createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');const port=portServer.address().port;await new Promise(r=>portServer.close(r));
  const env={...process.env,PORT:String(port),DRAW_GUESS_DATA_DIR:data,OPENROUTER_API_KEY:''};
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='';child.stderr.on('data',b=>log+=b);child.stdout.on('data',()=>{});
  const base=`http://127.0.0.1:${port}`,secret='fixture-shared-not-a-live-key';let cookie='';
  const api=async(path,value)=>{const res=await fetch(base+path,{headers:{Cookie:cookie,'Content-Type':'application/json','x-game-request':'1'},...(value===undefined?{}:{method:'POST',body:JSON.stringify(value)})});if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];const text=await res.text();assert(!text.includes(secret));assert.equal(res.status,200,text);return JSON.parse(text);};
  try{
    let ready=false;for(let i=0;i<150;i++){try{await api('/api/health');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}
    assert(ready,log);
    const initial=await api('/api/config');assert.equal(initial.players.length,23);assert.equal(initial.players.filter(p=>p.optional).length,9);assert.equal(initial.players.filter(p=>p.provider==='mcp').length,2);assert(initial.players.every(p=>!p.hasKey));
    const saved=await api('/api/openrouter-key',{apiKey:secret});assert(saved.hasKey);assert(saved.players.every(p=>p.hasKey===(p.provider==='openrouter')));
    const persisted=JSON.parse(await readFile(join(data,'credentials.json'),'utf8'));assert.equal(persisted.openrouterApiKey,secret);
    const players=initial.players.map(p=>({...p,enabled:false}));players[0]={...players[0],provider:'compatible',baseUrl:'https://example.test/v1'};
    players[1]={...players[1],apiKey:'individual-test-key'};
    const update=await api('/api/config',{players});assert.equal(update.players[0].hasKey,false);assert.equal(update.players[1].hasKey,true);assert(update.players.slice(2).every(p=>p.hasKey===(p.provider==='openrouter')));
    const cleared=await api('/api/openrouter-key',{clear:true});assert(!cleared.hasKey);assert(cleared.players[1].hasKey);assert(cleared.players.filter((_,i)=>i!==1).every(p=>!p.hasKey));
    for(const path of ['/.env','/.local/config.json','/server.mjs'])assert.equal((await fetch(base+path)).status,404);
    const blocked=await fetch(base+'/api/openrouter-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:secret})});assert.equal(blocked.status,403);
    const requests=[],mock=http.createServer(async(req,res)=>{
      requests.push({path:req.url,authorization:req.headers.authorization});
      res.setHeader('Content-Type','application/json');
      if(req.method==='GET'){res.end(JSON.stringify({data:[{id:'gpt-6.1-sol'}]}));return;}
      let body='';for await(const chunk of req)body+=chunk;
      const vision=JSON.parse(body).messages[0].content.some(part=>part.type==='image_url');
      await new Promise(r=>setTimeout(r,250));
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(vision?{guess:'雨伞'}:{shapes:[{type:'line',points:[[0,0],[10,10]]}]})}}]}));
    });
    mock.listen(0,'127.0.0.1');await once(mock,'listening');
    try{
      const endpoint=`http://127.0.0.1:${mock.address().port}`,key='fixture-model-list-key';
      const edited=cleared.players.map(p=>({...p}));edited[0]={...edited[0],baseUrl:endpoint+'/v1',provider:'compatible',apiKey:key};
      await api('/api/config',{players:edited});
      const result=await api('/api/model-list',{id:edited[0].id,baseUrl:endpoint+'/v1',provider:'compatible',apiKey:''});
      assert.equal(result.models[0].id,'gpt-6.1-sol');assert(!JSON.stringify(result).includes(key));assert.equal(requests[0].authorization,'Bearer '+key);
      await api('/api/model-list',{id:edited[0].id,baseUrl:endpoint+'/v2',provider:'compatible',apiKey:''});assert.equal(requests[1].authorization,undefined);
      edited[1]={...edited[1],baseUrl:endpoint+'/v2',provider:'compatible',apiKey:'second-fixture-key'};
      await api('/api/config',{players:edited});
      const testA=api('/api/test',{id:edited[0].id}),testB=api('/api/test',{id:edited[1].id});
      let active;for(let i=0;i<30;i++){active=(await api('/api/test-status')).active;if(active[edited[0].id]&&active[edited[1].id])break;await new Promise(r=>setTimeout(r,20));}
      assert(active[edited[0].id]&&active[edited[1].id]);
      const duplicate=await fetch(base+'/api/test',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json','x-game-request':'1'},body:JSON.stringify({id:edited[0].id})});assert.equal(duplicate.status,409);
      assert((await Promise.all([testA,testB])).every(result=>result.ok));assert.deepEqual((await api('/api/test-status')).active,{});
    }finally{await new Promise(resolve=>mock.close(resolve));}
  }finally{child.kill();await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,3000))]);await rm(data,{recursive:true,force:true});}
});
