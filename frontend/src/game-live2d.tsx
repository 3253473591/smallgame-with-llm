import { useEffect, useMemo, useRef, useState } from 'react';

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
  live2d?: Live2DMeta;
}

interface RoomEventDetail {
  room: {
    room_id: string;
    status: string;
    winner?: string | null;
    winner_player_id?: string | null;
    current_player_id?: string | null;
    revision?: number;
    participants?: RoomParticipant[];
  } | null;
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

function resolveAvatarState(
  participant: RoomParticipant,
  room: NonNullable<RoomEventDetail['room']>,
): { state: string; badge: string } {
  if (room.status === 'finished' || room.status === 'archived') {
    if (room.winner === 'draw') return { state: 'spectator', badge: '和棋' };
    if (room.winner_player_id) {
      return room.winner_player_id === participant.player_id
        ? { state: 'happy', badge: '获胜！' }
        : { state: 'sad', badge: '落败' };
    }
    if (room.winner === 'ai') return { state: 'happy', badge: '获胜！' };
    if (room.winner === 'human') return { state: 'sad', badge: '落败' };
    return { state: 'idle', badge: '已结束' };
  }
  if (room.status === 'playing' && room.current_player_id === participant.player_id) {
    return { state: 'thinking', badge: '思考中…' };
  }
  return { state: 'idle', badge: '观局中' };
}

function Live2DSeatCard({
  participant,
  avatarState,
  badge,
  paused,
}: {
  participant: RoomParticipant;
  avatarState: string;
  badge: string;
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
  return (
    <div
      className="game-live2d-card"
      data-player-id={participant.player_id}
      data-avatar-state={avatarState}
      style={{
        width: '132px',
        background: 'rgba(255, 255, 255, 0.94)',
        border: active ? '2px solid #ec4899' : '1px solid #e2e8f0',
        borderRadius: '12px',
        boxShadow: active ? '0 6px 18px rgba(236, 72, 153, 0.22)' : '0 4px 12px rgba(15, 23, 42, 0.12)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <div style={{ width: '132px', height: '150px', position: 'relative', background: 'linear-gradient(180deg,#fdf2f8,#f8fafc)' }}>
        {!fallback ? (
          <canvas
            ref={canvasRef}
            width={264}
            height={300}
            style={{ width: '132px', height: '150px', display: 'block' }}
            aria-label={`${participant.display_name} Live2D 角色`}
          />
        ) : live2d.portrait_url ? (
          <img
            src={live2d.portrait_url}
            alt={participant.display_name}
            style={{ width: '132px', height: '150px', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontSize: '28px' }}>✦</div>
        )}
      </div>
      <div
        style={{
          width: '100%',
          padding: '5px 8px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '4px',
          fontSize: '12px',
          background: '#fff',
          borderTop: '1px solid #f1f5f9',
        }}
      >
        <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#1e293b' }}>
          {participant.display_name}
        </strong>
        <span
          style={{
            flexShrink: 0,
            fontSize: '11px',
            padding: '1px 5px',
            borderRadius: '999px',
            background: active ? '#fce7f3' : avatarState === 'happy' ? '#dcfce7' : '#f1f5f9',
            color: active ? '#be185d' : avatarState === 'happy' ? '#15803d' : '#475569',
            fontWeight: 600,
          }}
        >
          {badge}
        </span>
      </div>
    </div>
  );
}

export function GameLive2DStage() {
  const [room, setRoom] = useState<RoomEventDetail['room']>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const onRoomUpdated = (event: Event) => {
      const detail = (event as CustomEvent<RoomEventDetail>).detail;
      setRoom(detail?.room || null);
    };
    window.addEventListener('smallgame:room-updated', onRoomUpdated);
    return () => window.removeEventListener('smallgame:room-updated', onRoomUpdated);
  }, []);

  const seats = useMemo(() => {
    if (!room?.participants) return [];
    return room.participants
      .filter((p) => p.role === 'ai' && p.live2d?.model_url)
      .slice(0, 4);
  }, [room]);

  if (!room || seats.length === 0) return null;

  return (
    <aside
      id="gameLive2DStage"
      aria-label="Live2D 陪玩角色"
      style={{
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: 40,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: '8px',
        pointerEvents: 'none',
      }}
    >
      <div style={{ display: 'flex', gap: '6px', pointerEvents: 'auto' }}>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setPaused((v) => !v)}
            style={{
              padding: '4px 10px',
              borderRadius: '999px',
              border: '1px solid #cbd5e1',
              background: 'rgba(255,255,255,0.92)',
              color: '#334155',
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            {paused ? '▶ 恢复动作' : '⏸ 暂停动作'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          style={{
            padding: '4px 10px',
            borderRadius: '999px',
            border: '1px solid #f472b6',
            background: 'rgba(255,255,255,0.95)',
            color: '#be185d',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {collapsed ? `✦ 展开 Live2D (${seats.length})` : '收起角色'}
        </button>
      </div>
      {!collapsed && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', pointerEvents: 'auto' }}>
          {seats.map((seat) => {
            const { state, badge } = resolveAvatarState(seat, room);
            return (
              <Live2DSeatCard
                key={`${room.room_id}:${seat.player_id}`}
                participant={seat}
                avatarState={state}
                badge={badge}
                paused={paused}
              />
            );
          })}
        </div>
      )}
    </aside>
  );
}
