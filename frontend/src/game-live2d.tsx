import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ThemeSwitcher } from './theme/theme-switcher';
import {
  getComfortPrefs,
  playTurnChime,
  saveComfortPrefs,
  type ComfortPrefs,
} from './theme/theme';

interface Live2DMeta {
  character_id?: string;
  model_url: string;
  portrait_url?: string;
  motion?: Record<string, number>;
}

interface RoomParticipant {
  player_id: string;
  display_name: string;
  role: string;
  participant_kind?: string;
  token?: string;
  live2d?: Live2DMeta;
}

interface TimelineEvent {
  sequence?: number;
  event_type?: string;
  sender?: { player_id?: string; display_name?: string; role?: string } | string;
  sender_player_id?: string;
  text?: string;
  move_label?: string;
}

interface RoomEventDetail {
  room: {
    room_id: string;
    game_name?: string;
    status: string;
    match_mode?: string;
    difficulty_label?: string;
    winner?: string | null;
    winner_player_id?: string | null;
    current_player_id?: string | null;
    revision?: number;
    participants?: RoomParticipant[];
  } | null;
  timeline?: TimelineEvent[];
}

interface CharacterView {
  load(): Promise<unknown>;
  setState(state: string): void;
  setPaused?(paused: boolean): void;
  destroy(): void;
}

interface AvatarModule {
  CharacterView: new (canvas: HTMLCanvasElement, options: Record<string, unknown>) => CharacterView;
}

let corePromise: Promise<void> | undefined;

function loadLive2DCore(): Promise<void> {
  if ((window as unknown as { Live2DCubismCore?: unknown }).Live2DCubismCore) {
    return Promise.resolve();
  }
  if (!corePromise) {
    corePromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/ai-assets/vendor/live2dcubismcore.min.js';
      script.onload = () => resolve();
      script.onerror = () => {
        corePromise = undefined;
        script.remove();
        reject(new Error('Live2D Core 加载失败'));
      };
      document.head.append(script);
    });
  }
  return corePromise;
}

function eventSenderId(ev: TimelineEvent): string {
  if (ev.sender_player_id) return ev.sender_player_id;
  if (ev.sender && typeof ev.sender === 'object' && ev.sender.player_id) {
    return ev.sender.player_id;
  }
  return '';
}

function latestSpeechByPlayer(timeline: TimelineEvent[]): Map<string, { text: string; seq: number }> {
  const map = new Map<string, { text: string; seq: number }>();
  for (let i = 0; i < timeline.length; i += 1) {
    const ev = timeline[i];
    const pid = eventSenderId(ev);
    const text = (ev.text || '').trim();
    if (!pid || !text) continue;
    if (ev.event_type === 'message' || ev.event_type === 'move' || ev.event_type === 'resign') {
      map.set(pid, { text, seq: ev.sequence ?? i + 1 });
    }
  }
  return map;
}

function resolveAvatarState(
  participant: RoomParticipant,
  room: NonNullable<RoomEventDetail['room']>,
  hasSpeech: boolean,
): { state: string; badge: string } {
  if (room.status === 'finished' || room.status === 'archived') {
    if (room.winner === 'draw') return { state: 'spectator', badge: '和棋' };
    if (room.winner_player_id) {
      return room.winner_player_id === participant.player_id
        ? { state: 'happy', badge: '获胜' }
        : { state: 'sad', badge: '落败' };
    }
    if (room.winner === 'ai') return { state: 'happy', badge: '获胜' };
    if (room.winner === 'human') return { state: 'sad', badge: '落败' };
    return { state: 'idle', badge: '结束' };
  }
  if (room.status === 'playing' && room.current_player_id === participant.player_id) {
    return { state: 'thinking', badge: '思考中…' };
  }
  if (hasSpeech) {
    return { state: 'confident', badge: '已发言' };
  }
  return { state: 'idle', badge: '等待中' };
}

function Live2DPortrait({
  participant,
  avatarState,
  paused,
  width,
  height,
}: {
  participant: RoomParticipant;
  avatarState: string;
  paused: boolean;
  width: number;
  height: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<CharacterView | null>(null);
  const [fallback, setFallback] = useState(false);
  const live2d = participant.live2d!;

  useEffect(() => {
    let disposed = false;
    setFallback(false);
    void (async () => {
      try {
        await loadLive2DCore();
        const moduleUrl = '/ai-assets/avatar-runtime.mjs';
        const runtime: AvatarModule = await import(/* @vite-ignore */ moduleUrl);
        if (disposed || !canvasRef.current) return;
        const instance = new runtime.CharacterView(canvasRef.current, {
          modelUrl: live2d.model_url,
          motion: live2d.motion || {},
          framing: 'portrait',
          onError: () => {
            if (!disposed) setFallback(true);
          },
        });
        viewRef.current = instance;
        instance.setState(avatarState);
        instance.setPaused?.(paused);
        await instance.load();
      } catch {
        if (!disposed) setFallback(true);
      }
    })();
    return () => {
      disposed = true;
      viewRef.current?.destroy();
      viewRef.current = null;
    };
  }, [live2d.model_url]);

  useEffect(() => {
    viewRef.current?.setState(avatarState);
  }, [avatarState]);

  useEffect(() => {
    viewRef.current?.setPaused?.(paused);
  }, [paused]);

  if (!fallback) {
    return (
      <canvas
        ref={canvasRef}
        width={width * 2}
        height={height * 2}
        style={{ width: `${width}px`, height: `${height}px`, display: 'block' }}
        aria-label={`${participant.display_name} Live2D 角色`}
      />
    );
  }
  if (live2d.portrait_url) {
    return (
      <img
        src={live2d.portrait_url}
        alt={participant.display_name}
        style={{ width: `${width}px`, height: `${height}px`, objectFit: 'cover', display: 'block' }}
      />
    );
  }
  return <span className="sg-live2d-glyph">{participant.display_name.slice(0, 1)}</span>;
}

function AlwaysOnLive2DCard({
  participant,
  avatarState,
  badge,
  speech,
  speechSeq,
  mode,
  paused,
  onExpand,
}: {
  participant: RoomParticipant;
  avatarState: string;
  badge: string;
  speech: string;
  speechSeq: number;
  mode: 'duel-wing' | 'multi-wing' | 'compact-bar';
  paused: boolean;
  onExpand: () => void;
}) {
  const active = avatarState === 'thinking';
  const isWing = mode !== 'compact-bar';
  const w = mode === 'duel-wing' ? 196 : mode === 'multi-wing' ? 164 : 68;
  const h = mode === 'duel-wing' ? 214 : mode === 'multi-wing' ? 176 : 74;

  return (
    <article
      className={`sg-live2d-card mode-${mode}${isWing ? ' is-wing' : ' is-compact'}${active ? ' is-active' : ''}`}
      data-player-id={participant.player_id}
      data-avatar-state={avatarState}
      onClick={onExpand}
      role="button"
      tabIndex={0}
      title={`点击放大查看 ${participant.display_name}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onExpand();
        }
      }}
    >
      <div className="sg-live2d-stage-box">
        <div className="sg-live2d-head">
          <strong className="sg-seat-name">{participant.display_name}</strong>
          <span className={`sg-seat-badge state-${avatarState}`}>{badge}</span>
        </div>
        <div className="sg-live2d-viewport" style={{ width: `${w}px`, height: `${h}px` }}>
          <Live2DPortrait
            participant={participant}
            avatarState={avatarState}
            paused={paused}
            width={w}
            height={h}
          />
        </div>
      </div>

      <div
        key={`${participant.player_id}:${speechSeq}`}
        className={`sg-live2d-bubble${speech ? ' has-speech' : ' is-placeholder'}${isWing ? ' is-wing-bubble' : ' is-bar-bubble'}`}
      >
        <p className="sg-live2d-bubble-text">
          {speech || (active ? '正在思考下一步棋路…' : '静待你的落子。')}
        </p>
      </div>
    </article>
  );
}

function ExpandedLive2DModal({
  participant,
  avatarState,
  badge,
  speech,
  paused,
  onTogglePause,
  onClose,
}: {
  participant: RoomParticipant;
  avatarState: string;
  badge: string;
  speech: string;
  paused: boolean;
  onTogglePause: () => void;
  onClose: () => void;
}) {
  return createPortal(
    <div
      className="sg-live2d-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${participant.display_name} 角色立绘`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sg-live2d-modal">
        <div className="sg-live2d-modal-head">
          <div className="sg-live2d-modal-title">
            <strong>{participant.display_name}</strong>
            <span className={`sg-seat-badge state-${avatarState}`}>{badge}</span>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" className="sg-btn" onClick={onTogglePause}>
              {paused ? '▶ 恢复' : '⏸ 暂停'}
            </button>
            <button type="button" className="sg-btn" onClick={onClose} aria-label="关闭角色弹窗">
              ×
            </button>
          </div>
        </div>
        <div className="sg-live2d-modal-canvas">
          <Live2DPortrait
            participant={participant}
            avatarState={avatarState}
            paused={paused}
            width={320}
            height={360}
          />
        </div>
        <p className="sg-live2d-modal-speech">
          {speech || (avatarState === 'thinking' ? '正在思考下一步棋路…' : '静待你的落子。')}
        </p>
      </div>
    </div>,
    document.body,
  );
}

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div
      className="sg-live2d-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="快捷键说明"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sg-live2d-modal">
        <div className="sg-live2d-modal-head">
          <div className="sg-live2d-modal-title">
            <strong>快捷键说明</strong>
          </div>
          <button type="button" className="sg-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="sg-shortcuts-list">
          <div className="sg-shortcut-item"><span>打开 / 关闭消息与棋谱</span><kbd className="sg-kbd">C</kbd></div>
          <div className="sg-shortcut-item"><span>打开 / 关闭游戏规则</span><kbd className="sg-kbd">R</kbd></div>
          <div className="sg-shortcut-item"><span>聚焦聊天输入框</span><kbd className="sg-kbd">/</kbd></div>
          <div className="sg-shortcut-item"><span>查看快捷键说明</span><kbd className="sg-kbd">?</kbd></div>
          <div className="sg-shortcut-item"><span>关闭当前弹窗或抽屉</span><kbd className="sg-kbd">Esc</kbd></div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function GameLive2DStage() {
  const [room, setRoom] = useState<RoomEventDetail['room']>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [prefs, setPrefs] = useState<ComfortPrefs>(() => getComfortPrefs());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'chat' | 'timeline'>('chat');
  const [unreadCount, setUnreadCount] = useState(0);

  const [isDuelWide, setIsDuelWide] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1180px)').matches : true,
  );
  const [isUltraWide, setIsUltraWide] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1560px)').matches : false,
  );

  const [hostEl, setHostEl] = useState<HTMLElement | null>(null);
  const [leftWingEl, setLeftWingEl] = useState<HTMLElement | null>(null);
  const [rightWingEl, setRightWingEl] = useState<HTMLElement | null>(null);
  const [themeHostEl, setThemeHostEl] = useState<HTMLElement | null>(null);
  const [prefsHostEl, setPrefsHostEl] = useState<HTMLElement | null>(null);

  const seenRoomRef = useRef<string>('');
  const seenChatCountRef = useRef<number>(0);
  const prevTurnMineRef = useRef<boolean>(false);
  const drawerOpenRef = useRef<boolean>(false);
  drawerOpenRef.current = drawerOpen;

  const updatePref = (patch: Partial<ComfortPrefs>) => {
    const next = saveComfortPrefs(patch);
    setPrefs(next);
  };

  useEffect(() => {
    const isDocked = Boolean(drawerOpen && prefs.drawerDocked);
    document.body.classList.toggle('sg-drawer-docked', isDocked);
    const dockBtn = document.getElementById('chatDrawerDockToggle');
    if (dockBtn) {
      dockBtn.setAttribute('aria-pressed', prefs.drawerDocked ? 'true' : 'false');
    }
    return () => {
      document.body.classList.remove('sg-drawer-docked');
    };
  }, [drawerOpen, prefs.drawerDocked]);

  useEffect(() => {
    const syncHosts = () => {
      setHostEl(document.getElementById('unifiedLive2DHost'));
      setLeftWingEl(document.getElementById('live2dLeftWing'));
      setRightWingEl(document.getElementById('live2dRightWing'));
      setThemeHostEl(document.getElementById('topbarThemeHost'));
      setPrefsHostEl(document.getElementById('topbarPrefsHost'));
    };
    syncHosts();

    const mqDuel = window.matchMedia('(min-width: 1180px)');
    const mqUltra = window.matchMedia('(min-width: 1560px)');
    const onDuelChange = (e: MediaQueryListEvent) => setIsDuelWide(e.matches);
    const onUltraChange = (e: MediaQueryListEvent) => setIsUltraWide(e.matches);
    setIsDuelWide(mqDuel.matches);
    setIsUltraWide(mqUltra.matches);
    mqDuel.addEventListener('change', onDuelChange);
    mqUltra.addEventListener('change', onUltraChange);

    const onRoomUpdated = (event: Event) => {
      const detail = (event as CustomEvent<RoomEventDetail>).detail;
      const nextRoom = detail?.room || null;
      const nextTimeline = Array.isArray(detail?.timeline) ? detail.timeline : [];
      setRoom(nextRoom);
      setTimeline(nextTimeline);
      syncHosts();

      const humanSeat = nextRoom?.participants?.find((p) => p.role === 'human');
      const isMyTurn = Boolean(
        nextRoom &&
        nextRoom.status === 'playing' &&
        humanSeat &&
        nextRoom.current_player_id === humanSeat.player_id,
      );
      const baseTitle = nextRoom?.game_name
        ? `SmallGame · ${nextRoom.game_name}`
        : 'SmallGame with LLM · 游戏对局';
      document.title = isMyTurn ? `● 轮到你了 · ${baseTitle}` : baseTitle;
      if (isMyTurn && !prevTurnMineRef.current) {
        playTurnChime();
      }
      prevTurnMineRef.current = isMyTurn;

      const chatEvents = nextTimeline.filter(
        (ev) => (ev.text || '').trim().length > 0 && (ev.event_type === 'message' || ev.event_type === 'move'),
      ).length;
      const nextRoomId = nextRoom?.room_id || '';
      if (!nextRoomId) {
        seenRoomRef.current = '';
        seenChatCountRef.current = 0;
        setUnreadCount(0);
        setDrawerOpen(false);
        setExpandedPlayerId(null);
      } else if (seenRoomRef.current !== nextRoomId) {
        seenRoomRef.current = nextRoomId;
        seenChatCountRef.current = chatEvents;
        setUnreadCount(0);
        setExpandedPlayerId(null);
      } else if (chatEvents > seenChatCountRef.current) {
        const delta = chatEvents - seenChatCountRef.current;
        seenChatCountRef.current = chatEvents;
        if (!drawerOpenRef.current) {
          setUnreadCount((prev) => prev + delta);
        }
      }
    };

    const onQuickClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('.sg-quick-chip') as HTMLElement | null;
      if (!target) return;
      const text = target.dataset.quickText || '';
      const input = document.getElementById('chatInput') as HTMLInputElement | null;
      if (!input || !text) return;
      input.value = text;
      input.focus();
    };

    window.addEventListener('smallgame:room-updated', onRoomUpdated);
    document.addEventListener('click', onQuickClick);
    return () => {
      mqDuel.removeEventListener('change', onDuelChange);
      mqUltra.removeEventListener('change', onUltraChange);
      window.removeEventListener('smallgame:room-updated', onRoomUpdated);
      document.removeEventListener('click', onQuickClick);
    };
  }, []);

  useEffect(() => {
    const toggleBtn = document.getElementById('chatDrawerToggle');
    const closeBtn = document.getElementById('closeChatDrawerButton');
    const dockBtn = document.getElementById('chatDrawerDockToggle');
    const scrim = document.getElementById('chatDrawerScrim');
    const panel = document.getElementById('chatDrawerPanel');
    const badge = document.getElementById('chatDrawerUnreadBadge');
    const tabChat = document.getElementById('drawerTabChat');
    const tabTimeline = document.getElementById('drawerTabTimeline');
    const chatPane = document.getElementById('recentChatFeed');
    const timelinePane = document.getElementById('drawerTimelinePane');

    if (panel) {
      panel.classList.toggle('is-open', drawerOpen);
      panel.setAttribute('aria-hidden', drawerOpen ? 'false' : 'true');
    }
    if (scrim) {
      scrim.classList.toggle('hidden', !drawerOpen);
      scrim.setAttribute('aria-hidden', drawerOpen ? 'false' : 'true');
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', drawerOpen ? 'true' : 'false');
    }
    if (badge) {
      badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      badge.classList.toggle('hidden', unreadCount <= 0);
    }
    if (tabChat && tabTimeline) {
      const isChat = drawerTab === 'chat';
      tabChat.classList.toggle('is-active', isChat);
      tabChat.setAttribute('aria-selected', isChat ? 'true' : 'false');
      tabTimeline.classList.toggle('is-active', !isChat);
      tabTimeline.setAttribute('aria-selected', !isChat ? 'true' : 'false');
      if (chatPane) chatPane.classList.toggle('drawer-pane-hidden', !isChat);
      if (timelinePane) timelinePane.classList.toggle('hidden', isChat);
    }

    const onToggle = () => {
      setDrawerOpen((open) => {
        const next = !open;
        if (next) setUnreadCount(0);
        return next;
      });
    };
    const onClose = () => setDrawerOpen(false);
    const onDockToggle = () => {
      setPrefs((prev) => saveComfortPrefs({ drawerDocked: !prev.drawerDocked }));
    };
    const onSelectChat = () => setDrawerTab('chat');
    const onSelectTimeline = () => setDrawerTab('timeline');

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Escape') {
        if (expandedPlayerId) {
          setExpandedPlayerId(null);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (prefsOpen) {
          setPrefsOpen(false);
          return;
        }
        if (drawerOpenRef.current) {
          setDrawerOpen(false);
        }
        return;
      }

      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        onToggle();
      } else if (e.key === 'r' || e.key === 'R') {
        const rulesBtn = document.getElementById('rulesButton');
        if (rulesBtn) {
          e.preventDefault();
          rulesBtn.click();
        }
      } else if (e.key === '/') {
        const input = document.getElementById('chatInput') as HTMLInputElement | null;
        if (input) {
          e.preventDefault();
          input.focus();
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };

    toggleBtn?.addEventListener('click', onToggle);
    closeBtn?.addEventListener('click', onClose);
    dockBtn?.addEventListener('click', onDockToggle);
    scrim?.addEventListener('click', onClose);
    tabChat?.addEventListener('click', onSelectChat);
    tabTimeline?.addEventListener('click', onSelectTimeline);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      toggleBtn?.removeEventListener('click', onToggle);
      closeBtn?.removeEventListener('click', onClose);
      dockBtn?.removeEventListener('click', onDockToggle);
      scrim?.removeEventListener('click', onClose);
      tabChat?.removeEventListener('click', onSelectChat);
      tabTimeline?.removeEventListener('click', onSelectTimeline);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen, drawerTab, unreadCount, expandedPlayerId, prefsOpen, shortcutsOpen]);

  const seats = useMemo(() => {
    if (!room?.participants) return [];
    return room.participants
      .filter((p) => p.role === 'ai' && p.live2d?.model_url)
      .slice(0, 6);
  }, [room]);

  const speechMap = useMemo(() => latestSpeechByPlayer(timeline), [timeline]);
  const hasSeats = Boolean(room && seats.length > 0);
  const expandedSeat = expandedPlayerId
    ? seats.find((s) => s.player_id === expandedPlayerId) ?? null
    : null;

  // Responsive always-on Live2D placement:
  //   - 1 AI seat @ >=1180px: right companion wing (220px) + bubble below
  //   - >=2 AI seats @ >=1560px: compact twin side wings (188px each, leaves ~1440px on 1080p!)
  //   - Otherwise: compact horizontal always-on Live2D + bubble bar above board
  const useDuelWing = Boolean(hasSeats && seats.length === 1 && isDuelWide && rightWingEl);
  const useMultiWings = Boolean(hasSeats && seats.length >= 2 && isUltraWide && leftWingEl && rightWingEl);

  useEffect(() => {
    const stage = document.getElementById('battleStage');
    if (stage) {
      stage.classList.toggle('has-unified-live2d', hasSeats);
      stage.classList.toggle('live2d-layout-duel', useDuelWing);
      stage.classList.toggle('live2d-layout-wings', useMultiWings);
    }
    return () => {
      stage?.classList.remove('has-unified-live2d', 'live2d-layout-duel', 'live2d-layout-wings');
    };
  }, [hasSeats, useDuelWing, useMultiWings]);

  const pauseButton = (
    <button
      type="button"
      className="sg-live2d-pause-btn"
      onClick={(e) => {
        e.stopPropagation();
        setPaused((v) => !v);
      }}
      title={paused ? '恢复角色动作' : '暂停角色动作'}
    >
      {paused ? '▶ 恢复动作' : '⏸ 暂停动作'}
    </button>
  );

  return (
    <>
      {themeHostEl && createPortal(<ThemeSwitcher compact />, themeHostEl)}

      {prefsHostEl &&
        createPortal(
          <div className="sg-prefs-wrap">
            <button
              type="button"
              className="pixel-btn secondary compact"
              aria-expanded={prefsOpen}
              title="偏好与主题设置"
              onClick={() => setPrefsOpen((v) => !v)}
            >
              ⚙ 设置
            </button>
          </div>,
          prefsHostEl,
        )}

      {prefsOpen &&
        createPortal(
          <div className="sg-prefs-popover" role="dialog" aria-label="对局偏好设置">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>对局偏好</h3>
              <button
                type="button"
                className="sg-btn"
                style={{ minHeight: '26px', padding: '0 8px' }}
                onClick={() => setPrefsOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="sg-prefs-section" style={{ borderTop: 0, paddingTop: 0 }}>
              <span className="sg-prefs-label">配色主题</span>
              <ThemeSwitcher />
            </div>
            <div className="sg-prefs-section">
              <label className="sg-prefs-row">
                <span>轮到我时播放提示音</span>
                <input
                  type="checkbox"
                  checked={prefs.sound}
                  onChange={(e) => updatePref({ sound: e.target.checked })}
                />
              </label>
              <label className="sg-prefs-row">
                <span>宽屏右侧停靠消息栏</span>
                <input
                  type="checkbox"
                  checked={prefs.drawerDocked}
                  onChange={(e) => updatePref({ drawerDocked: e.target.checked })}
                />
              </label>
              <label className="sg-prefs-row">
                <span>暂停 Live2D 角色动作</span>
                <input
                  type="checkbox"
                  checked={paused}
                  onChange={(e) => setPaused(e.target.checked)}
                />
              </label>
            </div>
            <div className="sg-prefs-section">
              <button
                type="button"
                className="sg-btn"
                onClick={() => {
                  setPrefsOpen(false);
                  setShortcutsOpen(true);
                }}
              >
                ⌨ 查看快捷键（?）
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Always-on Right Wing for 1v1 Duel (>= 1180px) */}
      {hasSeats &&
        room &&
        useDuelWing &&
        rightWingEl &&
        createPortal(
          <section className="sg-live2d-wing-stack" aria-label="对手 Live2D 与实时发言">
            {seats.map((seat) => {
              const entry = speechMap.get(seat.player_id);
              const speech = entry?.text || '';
              const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
              return (
                <AlwaysOnLive2DCard
                  key={`${room.room_id}:${seat.player_id}`}
                  participant={seat}
                  avatarState={state}
                  badge={badge}
                  speech={speech}
                  speechSeq={entry?.seq ?? 0}
                  mode="duel-wing"
                  paused={paused}
                  onExpand={() => setExpandedPlayerId(seat.player_id)}
                />
              );
            })}
            {pauseButton}
          </section>,
          rightWingEl,
        )}

      {/* Always-on Compact Twin Wings for Multiplayer (>= 1560px) */}
      {hasSeats &&
        room &&
        useMultiWings &&
        leftWingEl &&
        rightWingEl && (
          <>
            {createPortal(
              <section className="sg-live2d-wing-stack" aria-label="左侧角色 Live2D 与发言">
                {seats
                  .filter((_, i) => i % 2 === 0)
                  .map((seat) => {
                    const entry = speechMap.get(seat.player_id);
                    const speech = entry?.text || '';
                    const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
                    return (
                      <AlwaysOnLive2DCard
                        key={`${room.room_id}:${seat.player_id}`}
                        participant={seat}
                        avatarState={state}
                        badge={badge}
                        speech={speech}
                        speechSeq={entry?.seq ?? 0}
                        mode="multi-wing"
                        paused={paused}
                        onExpand={() => setExpandedPlayerId(seat.player_id)}
                      />
                    );
                  })}
              </section>,
              leftWingEl,
            )}
            {createPortal(
              <section className="sg-live2d-wing-stack" aria-label="右侧角色 Live2D 与发言">
                {seats
                  .filter((_, i) => i % 2 === 1)
                  .map((seat) => {
                    const entry = speechMap.get(seat.player_id);
                    const speech = entry?.text || '';
                    const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
                    return (
                      <AlwaysOnLive2DCard
                        key={`${room.room_id}:${seat.player_id}`}
                        participant={seat}
                        avatarState={state}
                        badge={badge}
                        speech={speech}
                        speechSeq={entry?.seq ?? 0}
                        mode="multi-wing"
                        paused={paused}
                        onExpand={() => setExpandedPlayerId(seat.player_id)}
                      />
                    );
                  })}
                {pauseButton}
              </section>,
              rightWingEl,
            )}
          </>
        )}

      {/* Always-on Compact Horizontal Live2D + Bubble Bar (1024-1559px multiplayer / <1180px duel) */}
      {hasSeats &&
        room &&
        !useDuelWing &&
        !useMultiWings &&
        hostEl &&
        createPortal(
          <section className="sg-live2d-bar" aria-label="对局角色 Live2D 与实时发言">
            <div className="sg-live2d-bar-seats">
              {seats.map((seat) => {
                const entry = speechMap.get(seat.player_id);
                const speech = entry?.text || '';
                const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
                return (
                  <AlwaysOnLive2DCard
                    key={`${room.room_id}:${seat.player_id}`}
                    participant={seat}
                    avatarState={state}
                    badge={badge}
                    speech={speech}
                    speechSeq={entry?.seq ?? 0}
                    mode="compact-bar"
                    paused={paused}
                    onExpand={() => setExpandedPlayerId(seat.player_id)}
                  />
                );
              })}
            </div>
            {pauseButton}
          </section>,
          hostEl,
        )}

      {expandedSeat && room && (() => {
        const entry = speechMap.get(expandedSeat.player_id);
        const speech = entry?.text || '';
        const { state, badge } = resolveAvatarState(expandedSeat, room, Boolean(speech));
        return (
          <ExpandedLive2DModal
            participant={expandedSeat}
            avatarState={state}
            badge={badge}
            speech={speech}
            paused={paused}
            onTogglePause={() => setPaused((v) => !v)}
            onClose={() => setExpandedPlayerId(null)}
          />
        );
      })()}

      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
    </>
  );
}
