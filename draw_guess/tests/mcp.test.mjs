import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {McpPlayers,authenticateMcpPlayer} from '../lib/mcp-players.mjs';
import {CONFIG_VERSION} from '../lib/providers.mjs';

const player=(id,key)=>({id,name:id,provider:'mcp',model:'desktop-agent',apiKey:key,baseUrl:'',color:'#3155d9',enabled:true,characterId:'none',reasoningEffort:'auto',timeoutSeconds:60});
const players=[player('desktop-a','fixture-key-one-1234'),player('desktop-b','fixture-key-two-1234')];
const read=result=>JSON.parse(result.content[0].text);

test('MCP tasks cannot be read or submitted by another seat and are cancelled with their game',async()=>{
  const queue=new McpPlayers(),controller=new AbortController(),[a,b]=players;
  assert.equal(authenticateMcpPlayer(players,a.id,`Bearer ${b.apiKey}`),null);
  assert.equal(authenticateMcpPlayer(players,a.id,`Bearer ${a.apiKey}`),a);
  const response=queue.request(a,'private drawing prompt',null,controller.signal);
  const task=await queue.next(a);
  assert(task);assert.equal(await queue.next(b),null);
  assert.equal(queue.status(a).claimed,1);assert.equal(queue.status(a).unclaimed,0);assert(queue.status(a).listening);
  assert.throws(()=>queue.submit(b,task.id,'{}'),/任务不存在/);
  assert.throws(()=>queue.submit(a,task.id,'[]'),/JSON 对象/);
  assert.equal((await queue.next(a)).id,task.id);
  queue.submit(a,task.id,'{"guess":"答案"}');
  assert(queue.status(a).lastSubmitAt);
  assert.equal(await response,'{"guess":"答案"}');
  assert.throws(()=>queue.submit(a,task.id,'{}'),/已交卷/);
  const cancelled=queue.request(a,'cancel me',null,controller.signal);
  const cancelledTask=await queue.next(a);
  controller.abort();await assert.rejects(cancelled,/已取消/);
  assert.equal(await queue.next(a),null);
  assert.throws(()=>queue.submit(a,cancelledTask.id,'{}'),/已取消/);
  queue.close();
});

test('MCP distinguishes an unclaimed task from work in progress and times out a disconnected client promptly',async()=>{
  const queue=new McpPlayers({claimTimeoutMs:30}),a=players[0];
  const pending=queue.request(a,'waiting',null,null);
  assert.equal(queue.status(a).unclaimed,1);assert.equal(queue.status(a).claimed,0);assert(!queue.status(a).listening);
  await assert.rejects(pending,/未领取任务/);assert.equal(queue.status(a).pending,0);
  const submitted=queue.request(a,'drawing',null,null),task=await queue.next(a);
  assert.equal(queue.status(a).claimed,1);await delay(50);assert.equal(queue.status(a).pending,1);
  queue.submit(a,task.id,'{"shapes":[]}');await submitted;queue.close();
});

test('two standard stdio MCP clients play a real relay, receiving only their task and PNG', {timeout:45000}, async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'draw-guess-mcp-test-'));
  await writeFile(join(dataDir,'config.json'),JSON.stringify({version:CONFIG_VERSION,players:[players[0]]}));
  const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
  const cwd=new URL('..',import.meta.url);
  const game=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,PORT:String(port),DRAW_GUESS_DATA_DIR:dataDir},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let log='',cookie='';game.stderr.on('data',chunk=>log+=chunk);game.stdout.on('data',()=>{});
  const base=`http://127.0.0.1:${port}`;
  const api=async(path,body)=>{
    const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','x-game-request':'1',Cookie:cookie},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
    const text=await response.text();assert(response.ok,text);
    for(const p of players)assert(!text.includes(p.apiKey));
    return JSON.parse(text);
  };
  const clients=players.map(p=>({client:new Client({name:p.name,version:'1.0.0'}),transport:new StdioClientTransport({command:process.execPath,args:['mcp-server.mjs'],cwd:fileURLToPath(cwd),env:{DRAW_GUESS_MCP_PLAYER_ID:p.id,DRAW_GUESS_MCP_KEY:p.apiKey,DRAW_GUESS_MCP_PORT:String(port)}})}));
  const call=(index,name,args={})=>clients[index].client.callTool({name,arguments:args});
  try{
    let ready=false;for(let i=0;i<150;i++){try{await api('/api/health');ready=true;break;}catch{await delay(100);}}assert(ready,log);
    const initial=await api('/api/config');
    assert.equal(initial.players[0].provider,'mcp');assert(initial.players[0].hasKey);
    const saved=await api('/api/config',{players:[{...initial.players[0],apiKey:''},players[1]]});
    assert.equal(saved.players.length,2);assert(saved.players.every(p=>p.hasKey&&p.provider==='mcp'));
    await Promise.all(clients.map(({client,transport})=>client.connect(transport)));
    for(const {client} of clients)assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),['player_status','submit_response','validate_drawing_ops','wait_for_task']);
    const previewRes=await call(0,'validate_drawing_ops',{edit:JSON.stringify({protocolVersion:2,ops:[{op:'add',shape:{type:'ellipse',x:500,y:300,rx:50,ry:50,color:'#222',width:5}}]})});
    assert.equal(read(previewRes).protocolVersion,2);
    assert.equal(read(previewRes).shapeCount,1);
    assert(previewRes.content.some(c=>c.type==='image'&&c.mimeType==='image/png'));
    assert.equal(read(await call(0,'player_status')).playerId,players[0].id);
    assert.equal(read(await call(0,'wait_for_task',{waitSeconds:0})).status,'waiting');
    const rejected=await fetch(base+'/api/mcp/status',{method:'POST',headers:{'Content-Type':'application/json','x-game-request':'1',Authorization:`Bearer ${players[1].apiKey}`},body:JSON.stringify({playerId:players[0].id})});
    assert.equal(rejected.status,403);
    await api('/api/start',{playerIds:players.map(p=>p.id),human:false,mode:'relay',category:'成语',rounds:1,wordLevel:'easy',banter:false});
    const draw=await Promise.all(clients.map((_,i)=>call(i,'wait_for_task',{waitSeconds:5})));
    const tasks=draw.map(read);assert(tasks.every(t=>t.status==='ready'&&t.prompt.includes('秘密答案')));assert.notEqual(tasks[0].taskId,tasks[1].taskId);assert.notEqual(tasks[0].prompt,tasks[1].prompt);
    const answer=JSON.stringify({shapes:[{type:'ellipse',x:500,y:300,rx:50,ry:50,color:'#222',width:5}],hint:null});
    assert((await call(1,'submit_response',{taskId:tasks[0].taskId,response:answer})).isError);
    for(let i=0;i<2;i++)assert(read(await call(i,'submit_response',{taskId:tasks[i].taskId,response:answer})).ok);
    assert((await call(0,'submit_response',{taskId:tasks[0].taskId,response:answer})).isError);
    const guesses=await Promise.all(clients.map((_,i)=>call(i,'wait_for_task',{waitSeconds:8})));
    for(let i=0;i<2;i++){
      const task=read(guesses[i]);assert.equal(task.status,'ready');assert(!task.prompt.includes('秘密答案'));
      const image=guesses[i].content.find(item=>item.type==='image');assert.equal(image.mimeType,'image/png');assert.equal(Buffer.from(image.data,'base64').subarray(1,4).toString(),'PNG');
      assert(read(await call(i,'submit_response',{taskId:task.taskId,response:'{"guess":"画龙点睛","reason":"圆形线条","confidence":42}'})).ok);
    }
    let state;for(let i=0;i<70;i++){state=(await api('/api/state')).game;if(state.phase==='finished')break;await delay(100);}
    assert.equal(state.phase,'finished');assert.equal(state.relay.completed,true);assert(state.chains.every(chain=>chain.steps.length===2&&chain.steps[1].text==='画龙点睛'));
  }finally{
    await Promise.allSettled(clients.map(({client})=>client.close()));
    game.kill();await Promise.race([once(game,'exit'),delay(3000)]);
    await rm(dataDir,{recursive:true,force:true});
  }
});
