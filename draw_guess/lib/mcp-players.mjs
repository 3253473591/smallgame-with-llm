import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {waitSeconds} from '../public/reasoning.mjs';

export const validMcpKey=key=>typeof key==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(key);
const digest=key=>createHash('sha256').update(key).digest();

export function authenticateMcpPlayer(players,id,authorization){
  const player=players.find(p=>p.id===id&&p.provider==='mcp');
  const key=typeof authorization==='string'&&authorization.startsWith('Bearer ')?authorization.slice(7):'';
  if(!player||!validMcpKey(player.apiKey)||!validMcpKey(key)||!timingSafeEqual(digest(player.apiKey),digest(key)))return null;
  return player;
}

export class McpPlayers {
  #pending=new Map();
  #activity=new Map();

  constructor({claimTimeoutMs=45000}={}){this.claimTimeoutMs=claimTimeoutMs;}

  #client(player){
    const key=digest(player.apiKey);
    let client=this.#activity.get(player.id);
    if(!client||!timingSafeEqual(client.key,key)){
      client={key,lastPollAt:null,lastSubmitAt:null,waiting:0};
      this.#activity.set(player.id,client);
    }
    return client;
  }

  request(player,prompt,image,signal){
    if(!validMcpKey(player.apiKey))throw new Error('请先在 AI 设置中填写这位选手的 MCP 连接密钥。');
    signal?.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const id=randomUUID(),deadline=Date.now()+waitSeconds(player)*1000;
      const settle=(error,response)=>{
        if(!this.#pending.delete(id))return;
        clearTimeout(timer);clearTimeout(claimTimer);signal?.removeEventListener('abort',cancel);
        if(error)reject(error);else resolve(response);
      };
      const cancel=()=>settle(new Error('已取消'));
      const timer=setTimeout(()=>settle(new Error(`MCP 选手等待 ${waitSeconds(player)} 秒未交卷。请检查桌面客户端是否正在接收任务，再重试。`)),deadline-Date.now());
      const task={id,playerId:player.id,key:digest(player.apiKey),prompt,image,deadline,settle,claimedAt:null};
      const claimWait=Math.min(this.claimTimeoutMs,waitSeconds(player)*1000);
      const claimTimer=setTimeout(()=>{
        if(task.claimedAt||this.#tasks(player).some(other=>other.id!==id&&other.claimedAt))return;
        settle(new Error(`MCP 客户端 ${Math.ceil(claimWait/1000)} 秒内未领取任务。请在该桌面 AI 的对话中运行 wait_for_task，再重试。`));
      },claimWait);
      task.claim=()=>{task.claimedAt??=Date.now();clearTimeout(claimTimer);};
      this.#pending.set(id,task);
      signal?.addEventListener('abort',cancel,{once:true});
    });
  }

  #tasks(player){
    if(!validMcpKey(player.apiKey))return [];
    const key=digest(player.apiKey);
    return [...this.#pending.values()].filter(task=>task.playerId===player.id&&task.deadline>Date.now()&&timingSafeEqual(task.key,key));
  }

  status(player){
    const tasks=this.#tasks(player),stored=this.#activity.get(player.id);
    const client=validMcpKey(player.apiKey)&&stored&&timingSafeEqual(stored.key,digest(player.apiKey))?stored:null;
    return {playerId:player.id,name:player.name,model:player.model,pending:tasks.length,claimed:tasks.filter(t=>t.claimedAt!==null).length,unclaimed:tasks.filter(t=>t.claimedAt===null).length,
      listening:!!client&&(client.waiting>0||client.lastPollAt!==null&&Date.now()-client.lastPollAt<25000),lastPollAt:client?.lastPollAt??null,lastSubmitAt:client?.lastSubmitAt??null};
  }

  async next(player,wait=0,signal){
    const deadline=Date.now()+wait*1000,client=this.#client(player);
    client.lastPollAt=Date.now();client.waiting++;
    try{
      do{
        const task=this.#tasks(player)[0];
        if(task){task.claim();return {id:task.id,prompt:task.prompt,image:task.image||null,deadline:new Date(task.deadline).toISOString()};}
        if(Date.now()>=deadline)break;
        await delay(Math.min(500,Math.max(0,deadline-Date.now())),undefined,{signal});
      }while(true);
      return null;
    }finally{client.waiting--;client.lastPollAt=Date.now();}
  }

  submit(player,id,response){
    const task=this.#tasks(player).find(item=>item.id===id);
    if(!task)throw new Error('任务不存在、已交卷、已取消或已过期。请重新领取任务。');
    if(typeof response!=='string'||response.length>1_000_000)throw new Error('回复必须是长度不超过 100 万字符的 JSON 对象。');
    let data;
    try{data=JSON.parse(response);}catch{throw new Error('回复必须是有效 JSON，请修正后重新提交。');}
    if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('回复顶层必须是 JSON 对象。');
    this.#client(player).lastSubmitAt=Date.now();
    task.settle(null,response);
    return {ok:true,taskId:id};
  }

  close(){
    for(const task of this.#pending.values())task.settle(new Error('游戏服务已关闭。'));
    this.#activity.clear();
  }
}
