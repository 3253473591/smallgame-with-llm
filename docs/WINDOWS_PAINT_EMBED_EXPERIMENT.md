# P2-02 Windows 画图原生窗口嵌入实验记录

## 实验环境
- **操作系统**：Windows 11 (`Windows-11-10.0.26300-SP0`)
- **系统画图版本**：`Microsoft.Paint` (`11.2609.441.0_x64__8wekyb3d8bbwe`)
- **可执行入口**：`%LOCALAPPDATA%\Microsoft\WindowsApps\mspaint.exe`（App Execution Alias 重解析点）
- **实验脚本**：`scripts/experiment_paint_embed.py`（基于 Win32 `EnumWindows` / `SetParent` / `SetWindowLongW` / `SetWindowPos` / `GetDpiForWindow` 与原生桌面宿主窗口）

## 实机测试结果
1. **启动与窗口激活**：通过 `WindowsApps\mspaint.exe <temp.png>` 可稳定启动新版 Windows 11 画图并打开临时 PNG，编辑保存后由 `app/windows_paint.py` 基于 `mtime_ns` 准确回传。
2. **原生 `SetParent` 嵌入限制**：
   - Windows 11 的新版画图为 MSIX 打包的 **WinUI 3 / XAML Islands** 应用，通过 AppModel 异步激活并采用多 HWND 合成树。
   - 跨进程 Win32 `SetParent` 无法稳定捕获并重设父窗口（实验结果：`set_parent_ok: false`、`child_retained_after_resize: false`），且跨进程重设父窗口会导致 XAML Islands 弹出菜单、焦点与 DPI 缩放异常。

## 结论与策略
按照 `docs/REFACTOR_PLAN.yaml` 中 P2-02 的验收准则：
- **默认且推荐模式**：保留并启用经过实机验证的 **外部编辑与自动图像同步流程**（`recommended_mode: "external_sync"`），包括「Windows 画图」一键打开、`mtime_ns` 增量自动同步、「同步画图」手动触发以及 `Ctrl+V` 剪贴板图像直接粘贴。
- 提供 `/api/paint/capabilities` 接口向前端报告本机画图能力与推荐模式，并保留 `scripts/experiment_paint_embed.py` 供后续在经典 Win32 画图环境复测。

## 回归补充

修复提交 `bac13a2` 为浏览器同步提供十进制 `mtime_token`，使纳秒时间戳在 JavaScript 中保持精度。导入图片统一按 1000×650 画布归一化，保留原始 Paint 会话的 8 MiB 文件限制，并对绘画提交与录像批次采用相匹配的请求大小限制。

通过独立临时会话和浏览器模拟 Paint 保存了一张约 2.27 MB 的高复杂度 PNG，验证自动导入、撤销、重做、重复轮询不覆盖撤销状态和约 5.97 MB 的完整绘画提交，提交返回 HTTP 200。自动化测试中使用模拟的 Paint 启动进程，避免终止用户正在编辑的画图窗口。原生窗口嵌入实验结论继续适用。
