# SmallGame with LLM

以本地 AI 陪玩为核心的小游戏平台，集成 React + TypeScript 分类大厅、FastAPI + SQLite 本地对局服务、36 款棋牌骰桌游与绘画游戏、多模型 AI 选手、Live2D 角色、四档难度与 AI 对弈、赛后逐步回放与 AI 复盘，以及升级版内置画板。

## 快速开始

### 环境要求
- Python 3.10+（推荐 3.11/3.12）
- Node.js 20+ 与 npm

### 一键本地启动
Windows（PowerShell / CMD）：
```powershell
.\scripts\start-local.ps1
```
或双击 `scripts\start-local.cmd`。

macOS / Linux：
```bash
./scripts/start-local.sh
```

启动脚本会自动检查虚拟环境、构建 `frontend/` React 应用、拉起内部 `draw_guess` 引擎工作服务与 `uvicorn app.local_gateway:app` 本地网关，并打开默认浏览器访问 `http://127.0.0.1:8772/`。一次启动即可游玩全部 36 款游戏与公共设置。

### 迁移已有本地配置与记录（可重复执行）
如果本机 `reference/` 中保留了原 `cedarduet` 或 `ai-draw-guess` 的配置、密钥、词库、录像或数据库，可运行幂等迁移脚本（不会覆盖已有目标文件，并自动升级 SQLite 表结构）：

```powershell
python scripts/import_reference_data.py
```

### MCP 客户端接入
生成本机棋牌/桌游 MCP 配置（支持 Antigravity / Codex 等客户端）：
```powershell
python scripts/local.py mcp-config --ai all
```
绘画游戏 MCP 服务位于 `draw_guess/mcp-server.mjs`，提供 `player_status`、`wait_for_task`、`validate_drawing_ops` 与 `submit_response` 工具。

## 核心功能
- **36 款游戏分类大厅**：棋类 14 款、牌类 13 款、骰子类 2 款、桌游 6 款、绘画类 1 款（含普通你画我猜与画画接龙）。
- **四档难度与 AI 对弈**：
  - **人机陪玩**：默认「休闲」，开放休闲 / 进阶 / 专家 / 极限四档。
  - **AI 对弈**：默认「专家」，仅开放专家 / 极限（休闲与进阶置灰且服务端拒绝），支持全自动完整对局与多视角实时观战。
- **对局记录与 AI 复盘**（`/?history=1`、`/?review=<room_id>`）：逐步回放、棋类引擎评分曲线、转折点/精彩操作/改进建议与候选着法定位，严格遵守隐藏信息与终局可见性规则。
- **升级版内置画板与 v2 协议**：自由画笔、铅笔、马克笔、喷枪、橡皮、调色板/自定义取色/吸管、直线、贝塞尔曲线、矩形、椭圆、多边形、区域填充、选区移动/缩放/旋转、画布平移、撤销/重做，以及 AI 渲染反馈与版本化增量操作协议（兼容旧版 JSON 笔画与录像导出）。

## AI 玩家与角色
大厅的「AI 角色与设置」统一管理模型、API 接入、密钥与 Live2D 角色（密钥仅保存在本机服务端，不进入 Git 仓库）。对局决策遵循各游戏的合法行动和可见信息，不得把对手隐藏状态当作已知事实。

NPC 可以依据公开信息正常推理和估计。不得以真实披露为目的直接报出自己的具体隐藏牌、骰子等私有状态。允许策略性的虚张声势，正常诈唬不受禁止。人设只影响合理行动之间的选择，不得为了维持性格故意走明显坏棋。具体对局强度遵从选定难度，共享 API 按模型支持的思考档位调整，极限使用最高可用档位。

## 回归测试
```powershell
# 从项目根目录执行前端构建校验
npm --prefix frontend run build

# 后端、游戏规则、难度、复盘、迁移与 Windows 画图自动化回归
python -m unittest discover -s tests -t . -v

# 绘画游戏与 v2 协议/MCP 测试
npm --prefix draw_guess test
```

P0 已移除远程联机邀请与相关接管入口。历史联机专项用例保留并标明跳过原因，本地网关回归负责验证这些入口被拒绝。可选的 Playwright 浏览器测试需要已安装 Chromium，也可以将 `SMALLGAME_BROWSER_EXECUTABLE` 指向本机 Chrome 路径。筹码兼容 DOM 测试需要 jsdom。

## 致谢
本项目基于以下两个项目的开发成果进行整合与扩展，感谢原作者及贡献者：
- [CedarDuet / 双弈](https://github.com/Zizuixixiang/cedarduet) — 游戏规则、棋类和桌游框架，以及本地对弈能力。
- [AI Draw & Guess / AI 你画我猜](https://github.com/kirobani/ai-draw-guess) — 绘画玩法、多模型 API 接入、角色立绘和 Live2D 体系。

本项目自有代码采用根目录的 [MIT License](LICENSE)。CedarDuet 来源代码遵循 [PolyForm Noncommercial License 1.0.0](licenses/CedarDuet-LICENSE)，AI Draw & Guess 来源代码遵循其 [MIT License](draw_guess/LICENSE)，角色、Live2D SDK 和第三方组件保留各自许可。

## 本地字体资源
完整霞鹜文楷字体作为本机可选资源保存在 `draw_guess/public/fonts/LXGWWenKai-Medium.ttf`。可从 `reference/` 中复制，或按 `draw_guess/data/font-source.json` 记录的来源安装。未安装时使用系统中文字体。原 OFL 许可与来源记录保留在项目中。
