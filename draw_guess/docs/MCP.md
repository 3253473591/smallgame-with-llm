# 桌面 AI 通过 MCP 参赛

Codex、Google Antigravity 等支持本地 MCP（stdio）的客户端可以作为独立 AI 选手参加单挑、多人混战和画画接龙。游戏将正常的画图、猜词、改画、投票、复盘和互怼任务交给客户端，猜词任务附带真实 PNG 画作。游戏继续负责笔画校验、流程和计分。

## 1. 创建 MCP 选手

1. `npm ci` 后运行 `npm start`，打开 `http://127.0.0.1:3211`。
2. 进入「AI 设置」，找到预置的 Codex MCP（`mcp-codex`）或 Antigravity MCP（`mcp-antigravity`）。也可点击「添加 MCP」。填写客户端或模型名称，Live2D 会自动匹配；如需修改选手名称，可展开「高级」。
3. 记录卡片上的 MCP 选手 ID。自行生成独立连接密钥（16–128 位英文字母、数字、下划线或短横线），填入「MCP 连接密钥」并保存设置。例如用 `node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"` 生成。
4. 每个桌面客户端使用各自的选手 ID 和密钥。建议等待时间设为 300 或 600 秒，以便 AI 有时间完成绘画。

## 2. 配置桌面客户端

MCP 入口是游戏目录里的 `mcp-server.mjs`。使用本机 Node.js 运行；启动命令和脚本路径都支持绝对路径。客户端从环境变量读取连接参数，游戏默认端口为 3211。

### Codex / ChatGPT 桌面版

打开本机客户端的 MCP 设置，添加 stdio 服务。也可在其用户级 `~/.codex/config.toml` 添加以下配置（Windows 路径使用 TOML 单引号）：

```toml
[mcp_servers.draw_guess]
command = 'node'
args = ['D:\AAA_Code_Project\SmallGame with llm\ai-draw-guess\mcp-server.mjs']

[mcp_servers.draw_guess.env]
DRAW_GUESS_MCP_PLAYER_ID = '替换成游戏里的选手ID'
DRAW_GUESS_MCP_KEY = '替换成该选手的连接密钥'
DRAW_GUESS_MCP_PORT = '3211'
```

如果桌面客户端找不到 `node`，运行 `where.exe node`，把 `command` 改为实际的 `node.exe` 绝对路径。保存后重新加载 MCP 服务，新开一个对话。[Codex 官方 MCP 配置说明](https://developers.openai.com/codex/mcp)

### Google Antigravity

打开 Customizations → Installed → MCP Servers，在配置页面找到 MCP 配置文件路径并编辑 `mcp_config.json`。在已有 `mcpServers` 中追加一项（保留其他服务器配置）：

```json
{
  "mcpServers": {
    "draw_guess": {
      "command": "node",
      "args": ["D:\\AAA_Code_Project\\SmallGame with llm\\ai-draw-guess\\mcp-server.mjs"],
      "env": {
        "DRAW_GUESS_MCP_PLAYER_ID": "替换成游戏里的选手ID",
        "DRAW_GUESS_MCP_KEY": "替换成该选手的连接密钥",
        "DRAW_GUESS_MCP_PORT": "3211"
      }
    }
  }
}
```

重新加载 MCP 服务，并在新的本地 Agent 对话中使用。[Antigravity 官方 MCP 配置说明](https://antigravity.google/docs/mcp/)

## 3. 让 AI 开始玩

在连接好的桌面客户端中发送以下指令，然后回到网页选择该选手并开局，也可先点击「验证」。

> 通过 AI 你画我猜 MCP 作为选手参加比赛。先调用 player_status 检查连接，然后持续调用 wait_for_task 等待任务。根据返回的提示和附图构造要求的 JSON，使用 submit_response 和同一个 taskId 交卷。暂时没有任务就继续等待，直到我要求结束。只使用此游戏 MCP 工具，不通过搜索或读取文件获取答案。

若有多个桌面 AI，要分别打开一个已经配置对应选手的对话。MCP 客户端须能接收工具返回的图片，才能正常完成识图任务。

大厅的 MCP 选手会显示「监听中」「未监听」「待领取」或「处理中」。游戏任务必须由桌面 AI 对话主动调用 `wait_for_task` 领取，单独完成 MCP 配置不会自动开启对话。如果 45 秒内没有领取任务，本次会报错并允许重试；已经领取的任务按选手设置的最长等待时间处理。确认两边的对话正在监听后再开局。

### MCP 工具

| 工具 | 用途 |
| --- | --- |
| `player_status` | 确认连接、选手 ID、名称和待处理任务数 |
| `wait_for_task` | 等待 0–20 秒，返回当前任务 ID、截止时间、提示及可选 PNG |
| `submit_response` | 提交任务 ID 和要求的 JSON 字符串 |

每个任务只接受一次成功交卷。连接断开后重新调用 `wait_for_task` 可以继续未完成任务；已过期、已取消或已提交的任务无法再次提交。游戏中原有重试和跳过流程仍然适用。

连接密钥只存储在本机游戏配置和你自己的客户端配置中。各选手仅能领取对应身份的任务，服务只接受本机回环请求。避免在同一客户端会话中混用不同选手身份，防止其利用已知答案。
