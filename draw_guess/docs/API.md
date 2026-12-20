# API 配置

## 官方 API / 中转 API / 本地模型

1. 在「AI 设置」选择现有选手，或点击「添加 API」。
2. 输入平台提供的 Base URL 和 API Key。常见官方地址会自动选择对应协议；特殊中转可在「高级」调整协议。
3. 点击「获取模型」从该接口读取模型列表，选择你的模型。若平台不提供模型列表，可手动填写完整模型 ID。
4. 保存设置，按需点击「验证」确认看图和游戏绘图能力。Live2D 随模型 ID 自动匹配，与接入渠道无关。

远程接口要求 HTTPS，本地模型支持 HTTP 回环地址。OpenAI / Grok 使用 Responses，Anthropic 使用 Messages，其余兼容服务通常使用 Chat Completions。

## 一把 OpenRouter Key（可选）

1. 在 [OpenRouter](https://openrouter.ai/settings/keys) 创建 Key 并配置可用额度。
2. 游戏主页点击「AI 设置」，展开「OpenRouter 统一 Key」并保存。
3. 为每位选手选择模型，按需在「高级」调整思考档位和最长等待时间。
4. 点「验证」检查识图和有效笔画，将发出两次计费请求。

统一 Key 只发送给 `https://openrouter.ai/api/v1`。为某位选手另填 Key 会覆盖统一 Key；换到其他地址不会自动带上统一 Key。密钥保存于 `.local/credentials.json`，个人配置在 `.local/config.json`；这些路径已被 Git 忽略。环境变量 `OPENROUTER_API_KEY` 可替代网页保存的统一 Key。

## 各平台接入说明

模型 ID 必须来自该平台，OpenRouter 的 `厂商/型号` 通常不能直接用于官方接口。若平台未提供模型目录，可手动填写并验证。

混元默认用 OpenRouter 的 `tencent/hy4`，也可以选 PackyCode 的 `hy4`，另填相应分组的 Key。MiniMax 可选米醋，同样需填该平台的 Key。千问、米醋和 PackyCode 与 OpenRouter 各自计费。

千问的 `qwen4-max-preview` 目前为 Token Plan 专属预览。持有 Token Plan Key 的用户可选「OpenAI 兼容接口」，使用 `https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1` 并手填型号。按量付费 Key 与订阅 Key 各有对应地址。可用期见[千问官方预览说明](https://platform.qianwenai.com/docs/developer-guides/getting-started/latest-model)。

GPT 也走 API 默认值。仅在已安装并登录 Codex CLI 的电脑上，才需要手动改为「Codex 命令行」；无此工具时可忽略，不影响其他玩家。

## MCP 桌面客户端

在「AI 设置」配置预置的 Codex MCP、Antigravity MCP，也可点击「添加 MCP」创建更多选手。设置独立连接密钥后，桌面客户端通过本机 MCP 服务参与比赛。详见 [MCP 接入说明](MCP.md)。

## 速度、费用、能力

- 「自动快速档」对允许关闭思考的型号关闭思考，对强制思考型号使用目录支持的最低档。不同平台不一定支持全部档位。
- 游戏需要支持图片输入和文字输出的模型。官方接口的模型列表可能包含其他模型，选择后请验证。
- 模型画图通过 JSON 笔画完成，原生生成图片的模型不适合此协议。
- 超时时间从发出请求开始计，最多可选 600 秒。多人同时请求可能触发平台限流；费用、延时和额度由平台决定。
- 模型列表读取失败时，可以手动输入该平台提供的模型 ID。
- 401/403 通常与 Key / 权限有关；404 检查地址和型号；429 检查余额、配额和速率；400 检查图片能力、协议与参数。

如果某个渠道必须通过本机 HTTP 代理，可以在 `.local/api-proxies.json` 配置精确域名与代理地址，例如 `{ "example.com": "http://127.0.0.1:7890" }`，重启游戏后，该域名的模型请求和模型列表会使用指定代理。其他域名沿用现有网络配置。该文件位于本地个人配置目录。

第三方服务的回执用于核对请求和响应，不构成模型真实性的独立认证。
