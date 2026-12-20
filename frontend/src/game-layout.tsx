/** React-owned game layout. Existing board renderers mount into the documented host slots. */
export function GameLayout() {
  return <>
    <div className="app">
        <header className="topbar sg-topbar">
          <div className="topbar-leading sg-topbar-left">
            <a className="home-link" href="/" aria-label="返回游戏大厅" title="返回游戏大厅">←</a>
            <a className="brand" href="/" aria-label="返回 SmallGame 首页">
              <span className="brand-mark-pill" aria-hidden="true">S</span>
              <span>SmallGame</span>
            </a>
          </div>
          <div className="top-actions sg-topbar-right">
            <span className="service-badge">本地对局</span>
            <span id="pairLabel" className="pair-label">正在读取玩家…</span>
            <div id="topbarThemeHost" className="sg-topbar-theme-host"></div>
            <div className="chip-wallet-actions hidden" aria-hidden="true">
              <a id="chipBalanceLink" className="chip-balance-link" href="/chips"
                 aria-label="我的筹码，进入筹码中心">
                <span className="chip-wallet-icon" aria-hidden="true">🪙</span>
                <strong id="humanChipBalance" className="chip-balance"
                        aria-label="当前人类筹码余额">—</strong>
              </a>
              <a id="chipCenterLink" className="chip-center-button" href="/chips">
                <span className="chip-center-label">筹码中心</span><span id="chipCenterUnreadBadge" className="unread-badge hidden"
                  aria-label="筹码中心未读数量">0</span>
              </a>
            </div>
          </div>
        </header>
    
        <main className="duel-main">
          <section id="loadingView" className="gate-view pixel-card">
            <span className="gate-glyph">棋</span>
            <p className="eyebrow">正在加载对局环境…</p>
          </section>
    
          <section id="unboundView" className="gate-view pixel-card hidden">
            <span className="gate-glyph">!</span>
            <div>
              <p className="eyebrow">需要本地身份</p>
              <h1>本地玩家身份不可用</h1>
              <p>请确认应用由本地启动脚本运行。</p>
            </div>
            <a className="pixel-btn" href="/">返回游戏大厅 →</a>
          </section>
    
          <section id="lobbyView" className="lobby-view hidden">
            <div className="lobby-header">
              <div className="lobby-title-row">
                <h1>创建或加入对局</h1>
                <button id="notificationBell" className="notification-bell lobby-notification-bell" type="button"
                        aria-label="对局通知（未读0）" title="对局通知" disabled>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 2h6v2h2v2h2v8h2v4H3v-4h2V6h2V4h2V2zm-2 6v6h10V8h-2V6H9v2H7zm2 12h6v2H9v-2z"></path>
                  </svg>
                  <span id="notificationUnreadBadge" className="unread-badge hidden"
                        aria-label="通知未读数量">0</span>
                </button>
              </div>
              <p id="heroPair" className="hero-pair">正在读取你的小机清单</p>
            </div>
    
            <p id="notice" className="notice" role="status"></p>
    
    
            <div className="lobby-stack">
              <section className="section-panel pixel-card create-panel">
                <div className="section-head">
                  <div>
                    <span className="tag pink">新对局</span>
                    <h2>开新对局</h2>
                  </div>
                </div>
                <div className="create-form">
                  <div className="create-form create-config">
                  <div className="participant-picker" data-selection-mode="single">
                    <label id="aiSingleField" className="pixel-field">
                      <span>选对手</span>
                      <select id="aiPlayer" aria-describedby="participantHint"></select>
                    </label>
                    <div id="aiMultiField" className="pixel-field ai-multi-field hidden">
                      <span id="aiMultiLabel">选对手</span>
                      <button id="aiMultiTrigger" className="ai-multi-trigger" type="button"
                              aria-haspopup="listbox" aria-expanded="false"
                              aria-controls="aiMultiMenu" aria-labelledby="aiMultiLabel aiMultiSummary"
                              aria-describedby="participantHint">
                        <span id="aiMultiSummary">请选择对手</span>
                        <span className="ai-multi-caret" aria-hidden="true">▾</span>
                      </button>
                      <div id="aiMultiMenu" className="ai-multi-menu hidden" role="listbox"
                           aria-multiselectable="true" aria-labelledby="aiMultiLabel"></div>
                    </div>
                  </div>
                  <div className="pixel-field">
                    <span>棋种 <span id="gameTokenEstimate" style={{"color": "#c95f72", "fontFamily": "system-ui,sans-serif"}}>（约20–60 token/轮）</span></span>
                    <div className="game-type-selects">
                      <select id="gameCategory" aria-label="游戏分类">
                        <option value="board">棋</option>
                        <option value="card">牌</option>
                        <option value="dice">骰</option>
                        <option value="tabletop">桌游</option>
                      </select>
                      <select id="gameType" aria-label="具体游戏">
                        <option value="banqi">翻翻棋 / 2人</option>
                        <option value="checkers">西洋跳棋 / 2人</option>
                        <option value="chinese_checkers">中国跳棋 / 2、3、4、6人</option>
                        <option value="jungle">斗兽棋 / 2人</option>
                        <option value="junqi">军棋 / 2人</option>
                        <option value="othello">黑白棋 / 2人</option>
                        <option value="tictactoe">井字棋 / 2人</option>
                        <option value="connect4">四子连珠 / 2人</option>
                        <option value="gomoku">五子棋 / 2人</option>
                        <option value="go">围棋 / 2人</option>
                        <option value="xiangqi">象棋 / 2人</option>
                        <option value="chess">国际象棋 / 2人</option>
                        <option value="dots_boxes">点格棋 / 2–4人</option>
                        <option value="uno">UNO / 2–6人</option>
                      </select>
                    </div>
                  </div>
                  <div className="create-settings">
                  <label className="pixel-field">
                    <span>对局模式</span>
                    <select id="matchMode" aria-label="对局模式" defaultValue="human_ai">
                      <option value="human_ai">人机陪玩</option>
                      <option value="ai_vs_ai">AI 对弈</option>
                    </select>
                  </label>
                  <label className="pixel-field">
                    <span>AI 难度</span>
                    <select id="difficulty" aria-label="AI 难度" aria-describedby="difficultyHint" defaultValue="casual">
                      <option value="casual">休闲 · 轻松陪玩</option>
                      <option value="advanced">进阶 · 策略挑战</option>
                      <option value="expert">专家 · 深度推理</option>
                      <option value="extreme">极限 · 最高强度</option>
                    </select>
                    <small id="difficultyHint" className="stake-game-hint" aria-live="polite"></small>
                  </label>
                  <label className="pixel-field">
                    <span className="first-player-label">谁先走</span>
                    <select id="mode">
                      <option value="human_first">你先手</option>
                      <option value="ai_first">小机先手</option>
                      <option value="random">随机</option>
                    </select>
                  </label>
                  <label className="pixel-field stake-field hidden" aria-hidden="true">
                    <span>本局筹码</span>
                    <input id="stake" type="number" min="0" step="1" inputMode="numeric" defaultValue="0" aria-describedby="stakeHint gameStakeHint" />
                    <small id="gameStakeHint" className="stake-game-hint" aria-live="polite"></small>
                  </label>
                  </div>
                  <div id="multiplayerOptions" className="multiplayer-options hidden">
                    <label className="pixel-field">
                      <span>目标桌型</span>
                      <select id="targetPlayerCount"></select>
                    </label>
                    <label className="npc-fill-toggle">
                      <input id="fillWithNpcs" type="checkbox" defaultChecked />
                      <span>空位由 NPC 补齐</span>
                    </label>
                    <p id="npcProviderHint" className="npc-provider-hint" aria-live="polite"></p>
                  </div>
                  </div>
                  <button id="createButton" className="pixel-btn create-submit" type="button" disabled>创建对局 →</button>
                </div>
                <div id="seatPreview" className="seat-preview hidden" aria-label="座位预览" aria-live="polite"></div>
                <div id="participantHint" className="create-note hidden" aria-hidden="true">
                  <span>●</span>
                  <p id="stakeHint"><span className="stake-default-copy" style={{"color": "inherit"}}>筹码必须是大于等于 0 的整数；0 筹码直接开局，非零筹码需对方确认，余额可为负。</span></p>
                </div>
              </section>
    
              <section id="pendingPanel" className="section-panel pixel-card pending-panel hidden">
                <div className="section-head compact-head">
                  <div>
                    <span className="tag pink">待确认</span>
                    <h2>待确认</h2>
                  </div>
                </div>
                <div id="pendingList" className="pending-list"></div>
              </section>
    
              <section className="section-panel pixel-card room-panel" aria-label="房间列表">
                <div className="room-list-topbar">
                  <div id="roomListScope" className="room-scope-tabs" role="tablist" aria-label="房间列表范围">
                    <button id="roomScopeMine" type="button" role="tab" data-room-scope="mine" aria-selected="true" aria-controls="roomScopePanel" tabIndex={0}>我的</button>
                    <button id="roomScopeMachines" type="button" role="tab" data-room-scope="machines" aria-selected="false" aria-controls="roomScopePanel" tabIndex={-1}>围观小机</button>
                  </div>
                  <button id="refreshRoomsButton" className="room-list-refresh" type="button" aria-label="刷新房间列表" title="刷新房间列表">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M19 10a7 7 0 0 0-12-4L4 9m16 6-3 3a7 7 0 0 1-12-4"/></svg>
                  </button>
                </div>
                <div id="roomScopePanel" className="room-panel-body" role="tabpanel" aria-labelledby="roomScopeMine">
                  <p id="roomScopeHint" className="room-scope-hint" aria-hidden="true">仅可观战，不能操作对局。</p>
                  <div id="roomList" className="room-list"></div>
                </div>
              </section>
            </div>
          </section>
    
          <section id="gameView" className="game-view hidden">
            <section id="inviteRoomPanel" className="pixel-card hidden" aria-live="polite"></section>
            <header className="game-header pixel-card">
              <div className="game-toolbar">
                <button id="backButton" className="pixel-btn secondary game-nav-btn" type="button">← 房间列表</button>
                <div className="game-heading">
                  <span id="gameBadge" className="tag pink">对局</span>
                  <h1 id="gameTitle">对局</h1>
                </div>
                <div className="game-toolbar-actions" aria-label="对局操作">
                  <button id="chatDrawerToggle" className="pixel-btn secondary compact chat-drawer-toggle" type="button"
                          aria-expanded="false" aria-controls="chatDrawerPanel" title="消息与记录 (C)">
                    <span>💬 消息与记录</span>
                    <span id="chatDrawerUnreadBadge" className="chat-drawer-unread hidden" aria-label="未读消息数">0</span>
                  </button>
                  <button id="refreshButton" className="pixel-btn secondary compact" type="button" aria-label="刷新局面" title="刷新局面">刷新</button>
                  <button id="rulesButton" className="pixel-btn secondary compact" type="button"
                          aria-expanded="false" aria-controls="rulesDrawer" title="查看规则 (R)">规则</button>
                  <button id="resignButton" className="pixel-btn danger compact" type="button">认输</button>
                  <div id="topbarPrefsHost" className="sg-topbar-prefs-host"></div>
                </div>
              </div>
    
              <section className="game-meta" aria-label="对局信息">
                <div className="game-meta-line game-meta-primary">
                  <span className="game-meta-item room-number-item">
                    <span className="game-meta-label">房间号</span>
                    <strong id="roomId" className="room-number-value">—</strong>
                    <button id="copyRoomButton" className="room-copy-button" type="button"
                            aria-label="复制房间号">
                      <span className="room-copy-label" aria-hidden="true">复制</span>
                    </button>
                  </span>
                  <span className="game-meta-separator" aria-hidden="true">·</span>
                  <span className="game-meta-item">
                    <span className="game-meta-label">状态</span>
                    <strong id="status">—</strong>
                  </span>
                  <span className="game-meta-separator" aria-hidden="true">·</span>
                  <span className="game-meta-item">
                    <span className="game-meta-label">模式</span>
                    <strong id="roomDifficultyMeta">人机陪玩 · 休闲</strong>
                  </span>
                  <span className="game-meta-separator hidden" aria-hidden="true">·</span>
                  <span className="game-meta-item hidden" aria-hidden="true">
                    <span className="game-meta-label">筹码</span>
                    <strong id="roomStake">娱乐局</strong>
                  </span>
                </div>
                <div className="game-meta-line game-meta-secondary">
                  <div id="spectatorPerspective" className="game-meta-line spectator-perspective hidden">
                    <label htmlFor="spectatorSelect" className="game-meta-label">视角</label>
                    <select id="spectatorSelect" className="room-scope-select" aria-label="围观小机视角"></select>
                    <span id="spectatorName" role="button" tabIndex={0}></span>
                  </div>
                  <span id="roundMeta" className="game-meta-item hidden">
                    <strong id="roundText"></strong>
                  </span>
                  <span id="roundSeparator" className="game-meta-separator hidden" aria-hidden="true">·</span>
                  <span className="game-meta-item turn-item">
                    <strong id="turn">—</strong>
                  </span>
                </div>
              </section>
            </header>
            <p id="gameMessage" className="notice" role="status"></p>
    
            <section id="resultBanner" className="result-banner hidden" aria-live="polite">
              <span>对局结果</span>
              <div className="result-banner-copy">
                <strong id="resultBannerText">对局结束</strong>
                <small id="roomRetentionStatus">自动删除时间加载中</small>
              </div>
              <a id="reviewBannerLink" className="pixel-btn compact" href="/?history=1">AI 复盘</a>
              <button id="togglePreserveButton" className="pixel-btn secondary compact" type="button">保留此对局</button>
            </section>
    
            <section className="battle-stage pixel-card" id="battleStage">
              <div className="battle-stage-shell">
                <aside id="live2dLeftWing" className="live2d-wing live2d-wing-left" aria-label="左侧对局角色"></aside>
                <div className="battle-main-column">
                  <div id="unifiedLive2DHost" className="unified-live2d-host"></div>
                <div id="opponentRow" className="player-row opponent-row">
                  <div className="player-identity">
                    <span id="aiAvatar" className="player-avatar ai-avatar" aria-hidden="true">🤖</span>
                    <strong id="aiName" className="player-name ai-name">你的小机</strong>
                  </div>
                  <p id="aiSpeech" className="speech-bubble ai-speech hidden"></p>
                </div>
    
                <div id="tableLayout" className="table-layout layout-duel count-2" data-player-count="2">
                  <div id="roomParticipants" className="room-participants count-2 hidden"
                       aria-label="围桌席位"></div>
    
                  <div id="sharedSpeechSlot" className="shared-speech-slot hidden" aria-live="polite">
                    <div id="sharedSpeech" className="speech-bubble shared-speech empty" aria-hidden="true">
                      <span id="sharedSpeechAvatar" className="shared-speech-avatar" aria-hidden="true"></span>
                      <span className="shared-speech-copy">
                        <strong id="sharedSpeechName"></strong>
                        <span id="sharedSpeechText"></span>
                      </span>
                    </div>
                  </div>
    
                  <div className="board-zone">
                    <div className="board-frame">
                      <div id="board" className="board" aria-label="棋盘"></div>
                    </div>
                    <div id="gameControls" className="game-controls hidden"
                         aria-label="游戏专属操作"></div>
                    <div id="moveConfirm" className="move-confirm">
                      <span id="selectionHint">请先在棋盘上选择落点</span>
                      <button id="confirmMoveButton" className="pixel-btn" type="button" disabled>落子</button>
                    </div>
                  </div>
                </div>
    
                <div id="viewerParticipantSlot" className="viewer-participant-row hidden">
                  <p id="viewerSpeech" className="speech-bubble human-speech viewer-speech hidden"
                     aria-hidden="true" aria-live="polite">
                    <span id="viewerSpeechText" className="speech-bubble-text"></span>
                  </p>
                  <div id="viewerParticipant" className="viewer-participant-slot hidden"
                       aria-label="我的席位"></div>
                </div>
    
                <div id="humanRow" className="player-row human-row">
                  <div className="player-identity">
                    <span id="humanAvatar" className="player-avatar human-avatar" aria-hidden="true"></span>
                    <strong id="humanName" className="player-name human-name">你</strong>
                  </div>
                  <p id="humanSpeech" className="speech-bubble human-speech hidden">
                    <span id="humanSpeechText" className="speech-bubble-text"></span>
                  </p>
                </div>
    
                <section id="privateStatePanel" className="private-state-panel pixel-card hidden"
                         aria-label="我的信息，仅自己可见">
                  <span className="tag pink">我的信息 · PRIVATE</span>
                  <div id="privateStateContent"></div>
                </section>
                </div>
                <aside id="live2dRightWing" className="live2d-wing live2d-wing-right" aria-label="右侧对局角色"></aside>
              </div>
    
              <section id="gameChatArea" className="game-chat-area" aria-label="对局聊天">
                <div id="chatDrawerScrim" className="chat-drawer-scrim hidden" aria-hidden="true"></div>
                <aside id="chatDrawerPanel" className="chat-drawer-panel" role="dialog" aria-label="消息与对局记录" aria-hidden="true">
                  <div className="chat-drawer-head">
                    <div className="chat-drawer-tabs" role="tablist" aria-label="记录视图切换">
                      <button id="drawerTabChat" className="chat-drawer-tab is-active" type="button" role="tab" aria-selected="true">💬 发言记录</button>
                      <button id="drawerTabTimeline" className="chat-drawer-tab" type="button" role="tab" aria-selected="false">📜 完整棋谱</button>
                    </div>
                    <div className="chat-drawer-head-actions">
                      <button id="chatDrawerDockToggle" className="chat-drawer-dock" type="button" aria-pressed="false" title="停靠在右侧（宽屏不遮挡棋盘）">📌</button>
                      <button id="closeChatDrawerButton" className="chat-drawer-close" type="button" aria-label="关闭消息与记录">×</button>
                    </div>
                  </div>
                  <div id="recentChatFeed" className="recent-chat-feed" aria-label="最近发言">
                    <div className="recent-chat-heading" aria-hidden="true">最近发言</div>
                    <ol id="recentChatMessages" className="recent-chat-messages sg-log sg-log--chat" aria-live="polite"></ol>
                  </div>
                  <div id="drawerTimelinePane" className="drawer-timeline-pane hidden" aria-label="完整棋谱与时间线">
                    <ol id="timeline" className="history-list sg-log sg-log--timeline" aria-live="polite"></ol>
                  </div>
                </aside>
                <div className="chat-compose-bar">
                  <div className="sg-quick-replies" role="group" aria-label="快捷发言">
                    <button type="button" className="sg-quick-chip" data-quick-text="好棋！">好棋！</button>
                    <button type="button" className="sg-quick-chip" data-quick-text="等等，我想想。">等等我想想</button>
                    <button type="button" className="sg-quick-chip" data-quick-text="@小机 解释一下这步思路">@小机 解释思路</button>
                    <button type="button" className="sg-quick-chip" data-quick-text="再来一局！">再来一局</button>
                  </div>
                  <div className="chat-compose game-compose">
                    <div id="mentionOptions" className="mention-options hidden" role="listbox" aria-label="房间成员"></div>
                    <input id="chatInput" maxLength={500} type="text" placeholder="说点什么，输入 @ 可选择成员（/ 聚焦，C 打开记录）…" aria-label="消息内容"
                           role="combobox" aria-autocomplete="list" aria-controls="mentionOptions" aria-expanded="false" autoComplete="off" />
                    <button id="sendMessageButton" className="pixel-btn secondary" type="button">发送</button>
                  </div>
                </div>
              </section>
            </section>
    
            <button id="historyDrawerTab" className="history-drawer-tab hidden" type="button"
                    aria-expanded="false" aria-controls="historyDrawerPanel" aria-hidden="true">
              <span>📜对局记录</span>
            </button>
          </section>
        </main>
    
      </div>
    
      <div id="rulesScrim" className="drawer-scrim" aria-hidden="true">
        <section id="rulesDrawer" className="rules-drawer" role="dialog" aria-modal="true"
                 aria-labelledby="rulesTitle" aria-describedby="rulesGuide">
          <div className="drawer-head">
            <div>
              <span className="tag pink">规则说明</span>
              <h2 id="rulesTitle">游戏规则</h2>
            </div>
            <button id="closeRulesButton" className="pixel-btn secondary drawer-close" type="button" aria-label="关闭规则">×</button>
          </div>
          <p id="rulesGuide" className="rules-guide">建议先看目标，再看行动与特殊规则。</p>
          <div id="rulesText" className="rules-content" tabIndex={0} aria-label="规则正文"></div>
        </section>
      </div>
    
      <div id="historyDrawer" className="history-drawer hidden" aria-hidden="true">
        <aside id="historyDrawerPanel" className="history-drawer-panel" role="dialog" aria-label="对局记录">
          <button id="closeHistoryButton" className="history-close" type="button" aria-label="关闭对局记录">×</button>
        </aside>
      </div>
    
      <dialog id="dissolveRoomDialog" className="pixel-card invite-dialog dissolve-room-dialog"
              aria-labelledby="dissolveRoomTitle" aria-describedby="dissolveRoomDescription">
        <div className="invite-dialog-head">
          <h2 id="dissolveRoomTitle">确定解散房间？</h2>
        </div>
        <p id="dissolveRoomDescription" className="wait-mode-modal-copy"></p>
        <div className="invite-dialog-actions">
          <button id="dissolveRoomCancel" className="pixel-btn secondary" type="button" autoFocus>取消</button>
          <button id="dissolveRoomConfirm" className="pixel-btn danger" type="button">确认解散</button>
        </div>
      </dialog>
    
      <div id="waitModeModal" className="wait-mode-modal-backdrop hidden"
           role="dialog" aria-modal="true" aria-labelledby="waitModeModalTitle"
           aria-describedby="waitModeModalDescription" aria-hidden="true">
        <section className="wait-mode-modal pixel-card">
          <button id="dismissWaitModeModalButton" className="wait-mode-modal-close" type="button"
                  aria-label="仅关闭本次提示" title="仅关闭本次提示">×</button>
          <span className="tag pink">挂等提示</span>
          <h2 id="waitModeModalTitle">挂等模式</h2>
          <p id="waitModeModalDescription" className="wait-mode-modal-copy">想让小机自动接着下？回聊天窗口告诉它「开启挂等模式」。开启后，小机会用约 30 秒一次的短心跳持续等待；一次心跳结束不代表退出，轮到它时会自动继续。</p>
          <div className="wait-mode-modal-actions" aria-label="挂等提示偏好">
            <button id="closeWaitModalTodayButton" className="pixel-btn secondary" type="button">今日关闭</button>
            <button id="closeWaitModalForeverButton" className="pixel-btn" type="button">永久关闭</button>
          </div>
        </section>
      </div>
    
      <div id="resultModal" className="result-modal-backdrop hidden"
           role="dialog" aria-modal="true" aria-labelledby="resultModalTitle">
        <section className="result-modal pixel-card">
          <span className="tag pink">对局结束</span>
          <h2 id="resultModalTitle">对局结束</h2>
          <strong id="resultModalText">和棋</strong>
          <section id="partyResultRanking" className="liars-final-ranking hidden" aria-label="酒桌最终排名"></section>
          <label className="result-preserve-option" htmlFor="resultPreserveCheckbox">
            <input id="resultPreserveCheckbox" type="checkbox"
                   aria-describedby="resultRetentionHint resultModalMessage" />
            <span className="result-preserve-copy">
              <strong>保留本局棋谱和聊天记录</strong>
              <small id="resultRetentionHint">自动删除时间加载中</small>
            </span>
          </label>
          <p id="resultModalMessage" className="result-modal-message"
             role="status" aria-live="polite"></p>
          <div className="result-modal-actions result-action-row" aria-label="对局后续操作">
            <a id="reviewModalLink" className="pixel-btn" href="/?history=1">AI 复盘</a>
            <button id="rematchButton" className="pixel-btn" type="button">再来一局</button>
            <button id="finishGameButton" className="pixel-btn secondary" type="button">结束对局</button>
          </div>
        </section>
      </div>
    
      <div id="notificationModal" className="notification-modal-backdrop hidden"
           role="dialog" aria-modal="true" aria-labelledby="notificationModalTitle"
           aria-describedby="notificationModalHint" aria-hidden="true">
        <section className="notification-modal pixel-card">
          <div className="notification-modal-head">
            <div>
              <span className="tag pink">对局通知</span>
              <h2 id="notificationModalTitle">对局通知</h2>
            </div>
            <button id="closeNotificationModalButton"
                    className="notification-modal-close" type="button"
                    aria-label="关闭对局通知">×</button>
          </div>
          <p id="notificationModalHint" className="notification-modal-hint"></p>
          <div id="notificationList" className="notification-list" aria-live="polite"></div>
        </section>
      </div>
    
      <div id="toast" className="pixel-toast" role="status" aria-live="polite"></div>
  </>;
}
