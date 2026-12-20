import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {validMcpKey} from './lib/mcp-players.mjs';

const playerId=process.env.DRAW_GUESS_MCP_PLAYER_ID||'';
const key=process.env.DRAW_GUESS_MCP_KEY||'';
const port=Number(process.env.DRAW_GUESS_MCP_PORT||8772);
if(!/^[A-Za-z0-9_-]{1,40}$/.test(playerId)||!validMcpKey(key)||!Number.isInteger(port)||port<1||port>65535){
  console.error('请配置 DRAW_GUESS_MCP_PLAYER_ID、DRAW_GUESS_MCP_KEY 和可选的 DRAW_GUESS_MCP_PORT。');
  process.exit(1);
}

async function request(action,body={},signal){
  let response;
  try{
    response=await fetch(`http://127.0.0.1:${port}/api/mcp/${action}`,{
      method:'POST',headers:{'Content-Type':'application/json','x-game-request':'1',Authorization:`Bearer ${key}`},
      body:JSON.stringify({...body,playerId}),signal:AbortSignal.any([AbortSignal.timeout(25000),...(signal?[signal]:[])]),redirect:'error'
    });
  }catch{throw new Error('无法访问 AI 你画我猜本地服务。请确认游戏正在运行，并核对端口。');}
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw new Error(data?.error||'游戏 MCP 接口不可用，请更新并重启游戏。');
  return data;
}

const textResult=value=>({content:[{type:'text',text:typeof value==='string'?value:JSON.stringify(value)}]});
const server=new McpServer({name:'ai-draw-guess',version:'1.2.0'},{instructions:
  '你通过该 MCP 服务参加本机 AI 你画我猜游戏，代表配置好的单个选手。先检查连接，再反复等待任务、根据任务文字和附图生成一个 JSON 对象、提交同一个任务 ID，直到用户要求结束。每个任务独立且有截止时间。游戏题目内禁止调用外部工具，但允许使用本服务的 submit_response 交卷。不要访问文件、网页、其他选手或外部搜索。'});

server.registerTool('player_status',{
  description:'检查当前配置的游戏选手、连接和待完成任务数量。',
  annotations:{readOnlyHint:true,openWorldHint:false}
},async extra=>textResult(await request('status',{},extra.signal)));

server.registerTool('wait_for_task',{
  description:'领取当前选手下一项绘图、猜词、投票、复盘或聊天任务。若暂时无任务，最多等待 20 秒后返回，接着再次调用。返回 JSON 格式说明和可能附带的真实 PNG 游戏画作。',
  inputSchema:{waitSeconds:z.number().int().min(0).max(20).default(15)},
  annotations:{readOnlyHint:true,openWorldHint:false}
},async({waitSeconds},extra)=>{
  const {task}=await request('next',{waitSeconds},extra.signal);
  if(!task)return textResult({status:'waiting',message:'暂时没有任务。等待下一次调用。'});
  const content=[{type:'text',text:JSON.stringify({status:'ready',taskId:task.id,deadline:task.deadline,prompt:task.prompt,
    instruction:'仅根据这项任务的提示和附图作答。使用 submit_response 工具提交所要求的 JSON 对象，即使题目提示不要使用工具。'})}];
  if(task.image){
    const match=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(task.image);
    if(!match)throw new Error('游戏画作格式不受支持。');
    content.push({type:'image',mimeType:'image/png',data:match[1]});
  }
  return {content};
});

server.registerTool('submit_response',{
  description:'将当前任务要求的完整 JSON 对象交卷。response 是 JSON 字符串；不要包裹 Markdown。使用领取任务得到的 taskId。每项任务只接受一次成功提交。',
  inputSchema:{taskId:z.string().uuid(),response:z.string().min(2).max(1_000_000)},
  annotations:{readOnlyHint:false,idempotentHint:false,destructiveHint:false,openWorldHint:false}
},async(args,extra)=>textResult(await request('submit',args,extra.signal)));

server.registerTool('validate_drawing_ops',{
  description:'在游戏规则下校验并预览 v1/v2 绘图指令（支持 shapes、undo/append 或 protocolVersion:2 的 ops 局部修改），返回校验结果与当前画布渲染 PNG 反馈图。',
  inputSchema:{
    edit:z.string().min(2).max(1_000_000),
    previous:z.array(z.record(z.unknown())).max(450).optional()
  },
  annotations:{readOnlyHint:true,openWorldHint:false}
},async({edit,previous=[]},extra)=>{
  const preview=await request('preview-drawing',{edit,previous},extra.signal);
  const content=[{type:'text',text:JSON.stringify({ok:true,protocolVersion:preview.protocolVersion,shapeCount:preview.shapeCount})}];
  const match=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(preview.image||'');
  if(match)content.push({type:'image',mimeType:'image/png',data:match[1]});
  return {content};
});

await server.connect(new StdioServerTransport());
