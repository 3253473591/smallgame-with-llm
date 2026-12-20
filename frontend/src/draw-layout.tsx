/** React-owned drawing game layout with the existing game engine host slots. */
export function DrawLayout() {
  return <>
    <p id="assetSetupNotice" className="model-guide" hidden>Live2D 资源尚未安装完整。请按 README 运行 setup:avatars 并安装官方 Cubism Core；API 设置和游戏规则可以先使用。<a href="/help.html">查看说明</a></p>
    <div className="app-shell">
      <header className="topbar"><a href="/" className="brand" aria-label="返回游戏大厅"><span className="brand-icon">✎</span>你画我猜 <span className="brand-sub">AI 绘画对局</span></a><nav><span className="local-tag">本地游戏</span><a href="/characters.html" target="_blank" rel="noopener">角色预览</a><a href="/help.html" target="_blank" rel="noopener">玩法与接入</a><div id="drawThemeHost"></div><button id="settingsButton" className="quiet">AI 设置 <span aria-hidden="true">⚙</span></button></nav>
    </header>
      <main>
      <section id="lobby">
        <div className="mode-tabs" role="group" aria-label="游戏模式"><button data-mode="duel"><span>单人对战</span><small>你和一位 AI，轮流画、互相猜</small></button><button data-mode="battle" className="selected"><span>多人混战</span><small>多个 AI 同台比，你也可以加入</small><em>ARENA</em></button><button data-mode="relay"><span>传画接龙</span><small>一人一条链，同时传，最后拆开看</small><em>RELAY</em></button>
    </div>
        <div className="intro">
    <div><p className="eyebrow">一支笔，一场脑洞对决</p><h1>谁<span className="pink">画</span>得最好，<br />谁<span className="pink">猜</span>得最准？</h1><p className="intro-text">轮流当画手，看同一幅画，独立猜答案。<br />人类的灵魂画作，AI 能看懂几分？</p>
    </div>
    <aside className="rule-note"><span className="note-tape"></span><strong>比赛小抄</strong><p><b>3 次机会</b> · 猜中依次得 3 / 2 / 1 分</p><p><b>双向计分</b> · 画手同时获得猜中者的分数</p><p><b>公平猜题</b> · 画手不猜自己的题</p><p><b>还没猜中？</b> · 改几笔，再来一次</p>
    </aside>
    </div>
        <div className="setup-panel">
    <div className="setup-row"><span className="row-label">参赛选手</span>
    <div className="chips" id="players">
    </div>
    </div>
    <div className="setup-row"><span className="row-label">题目类别</span>
    <div className="chips" id="categories">
    </div>
    </div>
    <div className="setup-row idiom-level-row" id="idiomLevelRow"><span className="row-label">题库难度</span>
    <div className="idiom-level-content">
    <div className="chips" id="idiomLevels" role="group" aria-label="成语难度" aria-describedby="idiomLevelHelp">
    </div><p id="idiomLevelHelp" className="idiom-level-help" aria-live="polite"></p>
    </div>
    </div>
    <div className="setup-row hint-mode-row" id="hintModeRow"><span className="row-label">提示方式</span>
    <div className="hint-mode-content">
    <div className="chips" id="hintModes" role="group" aria-label="提示方式" aria-describedby="hintModeHelp">
    </div><p id="hintModeHelp" className="hint-mode-help" aria-live="polite"></p>
    </div>
    </div>
    <div className="setup-row final-setup"><span className="row-label">每人画几幅</span>
    <div className="segmented" id="roundOptions"><button data-rounds="1" className="selected">1 题</button><button data-rounds="2">2 题</button><button data-rounds="3">3 题</button><button data-rounds="5">5 题</button>
    </div><span id="relaySetupNote" className="relay-setup-note" hidden></span><button className="primary start" id="startButton">开始比赛 <span aria-hidden="true">✦</span></button><span id="matchInfo" className="muted"></span>
    </div>
    </div>
        <div className="lobby-footer"><span id="connectionInfo"></span><span>真实模型对战 · 每轮独立请求</span>
    </div>
      </section>
      <section id="game" hidden>
        <div className="game-top">
    <div><p className="eyebrow" id="roundLabel"></p><h2 id="wordLabel"></h2>
    </div>
    <div className="game-controls"><button type="button" id="focusDrawButton" className="sg-focus-draw-btn" aria-pressed="false" title="专注画图模式 (F)">⤢ 专注画图</button><label className="check"><input type="checkbox" id="autoContinue" defaultChecked /> 自动开始猜画</label><button className="quiet" id="finishButton">结束比赛</button>
    </div>
    </div>
        <div id="relayStageBar" className="relay-stage-bar" hidden>
    </div>
    <div className="arena">
    <div className="canvas-column">
    <div className="canvas-shell"><canvas id="canvas" width={1000} height={650} aria-label="你画我猜画布"></canvas>
    <div id="canvasStatus" className="canvas-status" hidden>
    </div>
    <div className="canvas-caption" id="canvasCaption">
    </div>
    </div>
          <div className="toolbar studio-toolbar" id="toolbar">
    <div className="tool-group" id="toolButtons" role="toolbar" aria-label="绘图工具">
      <button type="button" className="tool selected" data-tool="pen" aria-pressed="true" title="自由画笔">画笔</button>
      <button type="button" className="tool" data-tool="pencil" aria-pressed="false" title="铅笔">铅笔</button>
      <button type="button" className="tool" data-tool="marker" aria-pressed="false" title="马克笔">马克笔</button>
      <button type="button" className="tool" data-tool="spray" aria-pressed="false" title="喷枪">喷枪</button>
      <button id="eraserButton" type="button" className="tool" data-tool="eraser" aria-pressed="false" title="橡皮">橡皮</button>
      <span className="tool-divider"></span>
      <button type="button" className="tool" data-tool="straight" aria-pressed="false" title="直线">直线</button>
      <button type="button" className="tool" data-tool="curve" aria-pressed="false" title="曲线">曲线</button>
      <button type="button" className="tool" data-tool="rect" aria-pressed="false" title="矩形">矩形</button>
      <button type="button" className="tool" data-tool="ellipse" aria-pressed="false" title="椭圆">椭圆</button>
      <button type="button" className="tool" data-tool="polygon" aria-pressed="false" title="多边形（双击闭合）">多边形</button>
      <button type="button" className="tool" data-tool="fill" aria-pressed="false" title="区域填充">填充</button>
      <button type="button" className="tool" data-tool="eyedropper" aria-pressed="false" title="取色器">取色</button>
      <span className="tool-divider"></span>
      <button type="button" className="tool" data-tool="select" aria-pressed="false" title="框选并移动/缩放/旋转">选区</button>
      <button type="button" className="tool" data-tool="pan" aria-pressed="false" title="平移画布视角">平移</button>
    </div>
    <div className="tool-row-secondary">
      <div className="colors" id="colors"></div>
      <label className="color-picker-control" title="自定义取色">
        <input id="customColor" type="color" defaultValue="#202633" aria-label="自定义颜色" />
      </label>
      <label className="fill-toggle-control" title="几何图形自动填充当前颜色">
        <input id="shapeFillToggle" type="checkbox" /> 填色
      </label>
      <span className="tool-divider"></span>
      <label className="size-control">粗细 <input id="brushSize" type="range" min="1" max="45" defaultValue="5" aria-label="画笔粗细" /></label>
      <button id="undoButton" type="button" className="tool">撤销</button>
      <button id="redoButton" type="button" className="tool">重做</button>
      <button id="clearButton" type="button" className="tool">清空</button>
      <span className="tool-divider"></span>
      <button id="openPaintButton" type="button" className="tool" title="在 Windows 画图中打开当前画布，保存后自动回传">Windows 画图</button>
      <button id="syncPaintButton" type="button" className="tool" hidden title="立即从 Windows 画图同步已保存画作">同步画图</button>
      <span id="paintSyncStatus" className="paint-sync-status" role="status" aria-live="polite" hidden></span>
    </div>
    <div id="selectionBar" className="selection-bar" hidden>
      <span id="selectionCount">已选 0 个图形</span>
      <button id="scaleUpButton" type="button" className="tool">放大</button>
      <button id="scaleDownButton" type="button" className="tool">缩小</button>
      <button id="rotateButton" type="button" className="tool">旋转 15°</button>
      <button id="deleteSelectionButton" type="button" className="tool">删除选中</button>
      <button id="clearSelectionButton" type="button" className="tool">取消选区</button>
    </div>
    <div id="panBar" className="selection-bar" hidden>
      <span>画布已平移</span>
      <button id="resetPanButton" type="button" className="tool">重置视图</button>
    </div>
    </div>
          <div className="playback-controls" id="playbackControls" hidden><span id="playbackStatus" role="status"></span><button id="finishDrawingButton">直接看完整画面</button>
    </div>
    <div className="under-canvas" id="underCanvas">
    </div><label className="playback-speed">AI 落笔速度 <select id="playbackSpeed"><option value="slow">慢慢画</option><option value="normal">正常</option><option value="fast">快一点</option></select></label>
        </div>
    <aside className="play-sidebar">
    <div id="actionPanel" className="action-panel" aria-live="polite">
    </div>
    <div className="guess-heading"><h3>选手席</h3><span id="guessProgress"></span><button id="pauseSeats" aria-pressed="false">暂停动作</button>
    </div>
    <div id="guessers" className="guessers">
    </div><p className="privacy-note" id="privacyNote">其他选手的答案将在本题结束后公开。</p>
    </aside>
    </div>
      </section>
      <section id="results" hidden>
    </section>
    <section id="conversationPanel" className="match-chat" aria-label="对局聊天记录" hidden>
    <header className="chat-heading">
    <div><h3>对局聊天</h3><span className="chat-count">0 条</span>
    </div><select aria-label="筛选聊天记录"><option value="all">全部消息</option><option value="hint">提示</option><option value="guess">猜词与理由</option><option value="recap">赛后复盘</option></select>
    </header><p className="chat-empty">角色的提示、猜词和复盘会留在这里。</p>
    <div className="chat-log" role="log" aria-live="off" aria-label="历史对话" tabIndex={0}>
    </div>
    <footer><span>往上翻看历史 · 按题目记录</span><button className="chat-new" hidden>有新消息 ↓</button><label><input type="checkbox" defaultChecked />跟随最新</label>
    </footer>
    </section>
      </main>
    <footer className="page-footer">DRAW & GUESS <span>画得开心，猜得尽兴。</span>
    </footer>
    </div>
    <dialog id="settingsDialog">
      <div className="dialog-head">
    <div><h2>AI 设置</h2>
    </div><button id="closeSettings" className="icon-button" aria-label="关闭设置">×</button>
    </div>
      <div className="settings-toolbar">
        <span className="muted">填写 Base URL、API Key，获取或手动选择模型。Live2D 随模型自动匹配。</span>
        <div className="settings-add"><button id="addPlayer" className="quiet">＋ 添加 API</button><button id="addMcpPlayer" className="quiet">＋ 添加 MCP</button>
    </div>
      </div>
      <details className="shared-key-settings"><summary>OpenRouter 统一 Key（可选）</summary>
    <div className="shared-key-row"><label>API Key<input id="sharedOpenRouterKey" type="password" autoComplete="off" placeholder="OpenRouter API Key" /></label><button id="saveSharedKey">保存</button><button id="clearSharedKey" className="quiet">清除</button><span id="sharedKeyStatus" role="status"></span>
    </div></details>
      <datalist id="apiBaseUrls"></datalist>
      <div id="settingsPlayers">
    </div>
      <div className="dialog-footer"><a href="/help.html#connect-ai" target="_blank" rel="noopener" className="muted">接入帮助 ↗</a><span id="settingsStatus" role="status"></span><button id="saveSettings" className="primary">保存设置</button>
    </div>
    </dialog>
    <dialog id="relayPictureDialog">
    <div className="dialog-head"><h2 id="relayPictureTitle">接龙画作</h2><button id="closeRelayPicture" className="icon-button" aria-label="关闭接龙大图">×</button>
    </div><canvas id="relayPictureCanvas" width={1000} height={650} aria-label="接龙画作大图"></canvas>
    </dialog>
    <dialog id="confirmDialog"><h2 id="confirmTitle"></h2><p id="confirmText"></p>
    <div className="dialog-footer"><button id="confirmCancel" className="quiet">取消</button><button id="confirmYes" className="primary">确定</button>
    </div>
    </dialog>
    <div id="toast" className="toast" role="status" hidden>
    </div>
  </>;
}
