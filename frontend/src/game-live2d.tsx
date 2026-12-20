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

function latestSpeechByPlayer(timeline: TimelineEvent[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const ev of timeline) {
    const pid = eventSenderId(ev);
    const text = (ev.text || '').trim();
    if (!pid || !text) continue;
    if (ev.event_type === 'message' || ev.event_type === 'move' || ev.event_type === 'resign') {
      map.set(pid, text);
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
  compact,
  paused,
}: {
  participant: RoomParticipant;
  avatarState: string;
  badge: string;
  speech: string;
  compact: boolean;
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
  const portraitW = compact ? 76 : 104;
  const portraitH = compact ? 86 : 114;

  return (
    <article
      className={`unified-live2d-seat game-live2d-card${active ? ' is-active' : ''}${compact ? ' is-compact' : ''}`}
      data-player-id={participant.player_id}
      data-avatar-state={avatarState}
    >
      <div className="unified-live2d-avatar" style={{ width: `${portraitW}px`, height: `${portraitH}px` }}>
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
      <div className="unified-live2d-body">
        <div className="unified-live2d-header">
          <strong className="unified-live2d-name">{participant.display_name}</strong>
          <span className={`unified-live2d-badge state-${avatarState}`}>{badge}</span>
        </div>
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
  const [hostEl, setHostEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHostEl(document.getElementById('unifiedLive2DHost'));
    const onRoomUpdated = (event: Event) => {
      const detail = (event as CustomEvent<RoomEventDetail>).detail;
      setRoom(detail?.room || null);
      setTimeline(Array.isArray(detail?.timeline) ? detail.timeline : []);
      if (!hostEl) {
        setHostEl(document.getElementById('unifiedLive2DHost'));
      }
    };
    window.addEventListener('smallgame:room-updated', onRoomUpdated);
    return () => window.removeEventListener('smallgame:room-updated', onRoomUpdated);
  }, [hostEl]);

  const seats = useMemo(() => {
    if (!room?.participants) return [];
    return room.participants
      .filter((p) => p.role === 'ai' && p.live2d?.model_url)
      .slice(0, 4);
  }, [room]);

  const speechMap = useMemo(() => latestSpeechByPlayer(timeline), [timeline]);
  const active = Boolean(room && seats.length > 0 && hostEl);

  useEffect(() => {
    const stage = document.getElementById('battleStage');
    if (stage) {
      stage.classList.toggle('has-unified-live2d', active);
    }
    return () => {
      stage?.classList.remove('has-unified-live2d');
    };
  }, [active]);

  if (!active || !hostEl || !room) return null;

  const compact = seats.length > 1;
  return createPortal(
    <section
      id="gameLive2DStage"
      className={`unified-live2d-bar${compact ? ' is-multi' : ' is-duel'}`}
      aria-label="对局角色与发言"
    >
      <div className="unified-live2d-seats">
        {seats.map((seat) => {
          const speech = speechMap.get(seat.player_id) || '';
          const { state, badge } = resolveAvatarState(seat, room, Boolean(speech));
          return (
            <UnifiedLive2DSeat
              key={`${room.room_id}:${seat.player_id}`}
              participant={seat}
              avatarState={state}
              badge={badge}
              speech={speech}
              compact={compact}
              paused={paused}
            />
          );
        })}
      </div>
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
    </section>,
    hostEl,
  );
}
