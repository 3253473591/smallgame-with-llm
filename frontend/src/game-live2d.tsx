import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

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

function UnifiedLive2DSeat({
  participant,
  avatarState,
  badge,
  speech,
  speechSeq,
  mode,
  paused,
}: {
  participant: RoomParticipant;
  avatarState: string;
  badge: string;
  speech: string;
  speechSeq: number;
  mode: 'duel-wing' | 'multi-wing' | 'dense-wing' | 'compact-bar';
  paused: boolean;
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

  const active = avatarState === 'thinking';
  const isWing = mode !== 'compact-bar';
  const portraitW =
    mode === 'duel-wing' ? 196 : mode === 'multi-wing' ? 172 : mode === 'dense-wing' ? 144 : 76;
  const portraitH =
    mode === 'duel-wing' ? 226 : mode === 'multi-wing' ? 198 : mode === 'dense-wing' ? 164 : 86;

  return (
    <article
      className={`unified-live2d-seat game-live2d-card mode-${mode}${active ? ' is-active' : ''}${!isWing ? ' is-compact' : ' is-wing'}`}
      data-player-id={participant.player_id}
      data-avatar-state={avatarState}
    >
      <div className="unified-live2d-stage-card">
        <div className="unified-live2d-header">
          <strong className="unified-live2d-name">{participant.display_name}</strong>
          <span className={`unified-live2d-badge state-${avatarState}`}>{badge}</span>
        </div>
        <div
          className="unified-live2d-avatar"
          style={{ width: `${portraitW}px`, height: `${portraitH}px` }}
        >
          {!fallback ? (
            <canvas
              ref={canvasRef}
              width={portraitW * 2}
              height={portraitH * 2}
              style={{ width: `${portraitW}px`, height: `${portraitH}px`, display: 'block' }}
              aria-label={`${participant.display_name} Live2D 角色`}
            />
          ) : live2d.portrait_url ? (
            <img
              src={live2d.portrait_url}
              alt={participant.display_name}
              style={{ width: `${portraitW}px`, height: `${portraitH}px`, objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <span className="unified-live2d-glyph">✦</span>
          )}
        </div>
      </div>

      <div
        key={`${participant.player_id}:${speechSeq}`}
        className={`unified-live2d-bubble${speech ? ' has-speech' : ' is-placeholder'}${isWing ? ' is-wing-bubble' : ''}`}
      >
        <p className={`unified-live2d-speech${speech ? '' : ' is-placeholder'}`}>
          {speech || (active ? '正在思考下一步棋路…' : '静待你的落子。')}
        </p>
      </div>
    </article>
  );
}

export function GameLive2DStage() {
  const [room, setRoom] = useState<RoomEventDetail['room']>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [isWide, setIsWide] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1080px)').matches : true,
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'chat' | 'timeline'>('chat');
  const [unreadCount, setUnreadCount] = useState(0);

  const [hostEl, setHostEl] = useState<HTMLElement | null>(null);
  const [leftWingEl, setLeftWingEl] = useState<HTMLElement | null>(null);
  const [rightWingEl, setRightWingEl] = useState<HTMLElement | null>(null);

  const seenRoomRef = useRef<string>('');
  const seenChatCountRef = useRef<number>(0);
  const drawerOpenRef = useRef<boolean>(false);
  drawerOpenRef.current = drawerOpen;

  useEffect(() => {
    const syncHosts = () => {
      setHostEl(document.getElementById('unifiedLive2DHost'));
      setLeftWingEl(document.getElementById('live2dLeftWing'));
      setRightWingEl(document.getElementById('live2dRightWing'));
    };
    syncHosts();

    const mq = window.matchMedia('(min-width: 1080px)');
    const onMqChange = (e: MediaQueryListEvent) => setIsWide(e.matches);
    setIsWide(mq.matches);
    mq.addEventListener('change', onMqChange);

    const onRoomUpdated = (event: Event) => {
      const detail = (event as CustomEvent<RoomEventDetail>).detail;
      const nextRoom = detail?.room || null;
      const nextTimeline = Array.isArray(detail?.timeline) ? detail.timeline : [];
      setRoom(nextRoom);
      setTimeline(nextTimeline);
      syncHosts();

      const chatEvents = nextTimeline.filter(
        (ev) => (ev.text || '').trim().length > 0 && (ev.event_type === 'message' || ev.event_type === 'move'),
      ).length;
      const nextRoomId = nextRoom?.room_id || '';
      if (!nextRoomId) {
        seenRoomRef.current = '';
        seenChatCountRef.current = 0;
        setUnreadCount(0);
        setDrawerOpen(false);
      } else if (seenRoomRef.current !== nextRoomId) {
        seenRoomRef.current = nextRoomId;
        seenChatCountRef.current = chatEvents;
        setUnreadCount(0);
      } else if (chatEvents > seenChatCountRef.current) {
        const delta = chatEvents - seenChatCountRef.current;
        seenChatCountRef.current = chatEvents;
        if (!drawerOpenRef.current) {
          setUnreadCount((prev) => prev + delta);
        }
      }
    };

    window.addEventListener('smallgame:room-updated', onRoomUpdated);
    return () => {
      mq.removeEventListener('change', onMqChange);
      window.removeEventListener('smallgame:room-updated', onRoomUpdated);
    };
  }, []);

  // Wire up the collapsible chat drawer DOM controls in GameLayout
  useEffect(() => {
    const toggleBtn = document.getElementById('chatDrawerToggle');
    const closeBtn = document.getElementById('closeChatDrawerButton');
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
    if (drawerOpen) {
      const list = document.getElementById(drawerTab === 'chat' ? 'recentChatMessages' : 'timeline');
      if (list) {
        requestAnimationFrame(() => {
          list.scrollTop = list.scrollHeight;
        });
      }
    }

    const onToggle = () => {
      setDrawerOpen((open) => {
        const next = !open;
        if (next) setUnreadCount(0);
        return next;
      });
    };
    const onClose = () => setDrawerOpen(false);
    const onSelectChat = () => setDrawerTab('chat');
    const onSelectTimeline = () => setDrawerTab('timeline');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawerOpenRef.current) {
        setDrawerOpen(false);
      }
    };

    toggleBtn?.addEventListener('click', onToggle);
    closeBtn?.addEventListener('click', onClose);
    scrim?.addEventListener('click', onClose);
    tabChat?.addEventListener('click', onSelectChat);
    tabTimeline?.addEventListener('click', onSelectTimeline);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      toggleBtn?.removeEventListener('click', onToggle);
      closeBtn?.removeEventListener('click', onClose);
      scrim?.removeEventListener('click', onClose);
      tabChat?.removeEventListener('click', onSelectChat);
      tabTimeline?.removeEventListener('click', onSelectTimeline);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen, drawerTab, unreadCount]);

  const seats = useMemo(() => {
    if (!room?.participants) return [];
    return room.participants
      .filter((p) => p.role === 'ai' && p.live2d?.model_url)
      .slice(0, 4);
  }, [room]);

  const speechMap = useMemo(() => latestSpeechByPlayer(timeline), [timeline]);
  const hasSeats = Boolean(room && seats.length > 0);
  const useWings = Boolean(hasSeats && isWide && leftWingEl && rightWingEl);
  const isDuelWing = useWings && seats.length === 1;
  const isMultiWing = useWings && seats.length >= 2;

  useEffect(() => {
    const stage = document.getElementById('battleStage');
    if (stage) {
      stage.classList.toggle('has-unified-live2d', hasSeats);
      stage.classList.toggle('live2d-layout-duel', isDuelWing);
      stage.classList.toggle('live2d-layout-wings', isMultiWing);
    }
    return () => {
      stage?.classList.remove('has-unified-live2d', 'live2d-layout-duel', 'live2d-layout-wings');
    };
  }, [hasSeats, isDuelWing, isMultiWing]);

  if (!hasSeats || !room) return null;

  const pauseButton = (
    <div className="unified-live2d-controls">
      <button
        type="button"
        className="unified-live2d-toggle"
        onClick={() => setPaused((v) => !v)}
        title={paused ? '恢复角色动画' : '暂停角色动画'}
      >
        {paused ? '▶ 恢复动作' : '⏸ 暂停动作'}
      </button>
    </div>
  );

  // Desktop widescreen side-wings mode
  if (useWings && leftWingEl && rightWingEl) {
    const leftSeats = seats.length === 1 ? [] : seats.filter((_, idx) => idx % 2 === 0);
    const rightSeats = seats.length === 1 ? seats : seats.filter((_, idx) => idx % 2 === 1);
    const wingMode: 'duel-wing' | 'multi-wing' | 'dense-wing' =
      seats.length === 1 ? 'duel-wing' : seats.length === 2 ? 'multi-wing' : 'dense-wing';

    return (
      <>
        {leftSeats.length > 0 &&
          createPortal(
            <section
              id="gameLive2DStageLeft"
              className={`unified-live2d-wing-stack mode-${wingMode}`}
              aria-label="左侧对局角色与发言"
            >
              {leftSeats.map((seat) => {
                const entry = speechMap.get(seat.player_id);
                const speech = entry?.text || '';
                const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
                return (
                  <UnifiedLive2DSeat
                    key={`${room.room_id}:${seat.player_id}`}
                    participant={seat}
                    avatarState={state}
                    badge={badge}
                    speech={speech}
                    speechSeq={entry?.seq ?? 0}
                    mode={wingMode}
                    paused={paused}
                  />
                );
              })}
            </section>,
            leftWingEl,
          )}
        {createPortal(
          <section
            id="gameLive2DStage"
            className={`unified-live2d-wing-stack mode-${wingMode}`}
            aria-label="右侧对局角色与发言"
          >
            {rightSeats.map((seat) => {
              const entry = speechMap.get(seat.player_id);
              const speech = entry?.text || '';
              const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
              return (
                <UnifiedLive2DSeat
                  key={`${room.room_id}:${seat.player_id}`}
                  participant={seat}
                  avatarState={state}
                  badge={badge}
                  speech={speech}
                  speechSeq={entry?.seq ?? 0}
                  mode={wingMode}
                  paused={paused}
                />
              );
            })}
            {pauseButton}
          </section>,
          rightWingEl,
        )}
      </>
    );
  }

  // Narrow / mobile fallback: compact horizontal strip above the board
  if (!hostEl) return null;
  return createPortal(
    <section
      id="gameLive2DStage"
      className={`unified-live2d-bar${seats.length > 1 ? ' is-multi' : ' is-duel'}`}
      aria-label="对局角色与发言"
    >
      <div className="unified-live2d-seats">
        {seats.map((seat) => {
          const entry = speechMap.get(seat.player_id);
          const speech = entry?.text || '';
          const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
          return (
            <UnifiedLive2DSeat
              key={`${room.room_id}:${seat.player_id}`}
              participant={seat}
              avatarState={state}
              badge={badge}
              speech={speech}
              speechSeq={entry?.seq ?? 0}
              mode="compact-bar"
              paused={paused}
            />
          );
        })}
      </div>
      {pauseButton}
    </section>,
    hostEl,
  );
}
