# SmallGame with LLM

以本地 AI 陪玩为核心的小游戏平台。计划提供分类游戏大厅、多模型 AI 选手、Live2D 角色、可调节的对弈难度、赛后复盘与绘画互动。

## 开发计划

正在按 [REFACTOR_PLAN.yaml](docs/REFACTOR_PLAN.yaml) 逐步整合游戏功能。现有游戏服务可通过本地启动脚本运行。

```powershell
.\scripts\start-local.ps1
```

React 前端位于 `frontend/`；所需的游戏源代码已复制到本工程的 `app/`、`third_party/` 和 `draw_guess/` 等目录。两份参考仓库保留在本机 `reference/` 中。

## 致谢

本项目基于以下两个项目的开发成果进行整合与扩展，感谢原作者及贡献者。

- [CedarDuet / 双弈](https://github.com/Zizuixixiang/cedarduet) — 游戏规则、棋类和桌游框架，以及本地对弈能力。
- [AI Draw & Guess / AI 你画我猜](https://github.com/kirobani/ai-draw-guess) — 绘画玩法、多模型 API 接入、角色立绘和 Live2D 体系。

本项目自有代码采用根目录的 [MIT License](LICENSE)。CedarDuet 来源代码遵循 [PolyForm Noncommercial License 1.0.0](licenses/CedarDuet-LICENSE)，AI Draw & Guess 来源代码遵循其 [MIT License](draw_guess/LICENSE)，角色、Live2D SDK 和第三方组件保留各自许可。

## 本地字体资源

完整霞鹜文楷字体作为本机可选资源保存在 `draw_guess/public/fonts/LXGWWenKai-Medium.ttf`。可从 reference 中复制，或按 `draw_guess/data/font-source.json` 记录的来源安装。未安装时使用系统中文字体。原 OFL 许可与来源记录保留在项目中。
