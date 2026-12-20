import { useEffect, useMemo, useState } from 'react';
import { ThemeSwitcher } from './theme/theme-switcher';
import './styles.css';

interface ReplayActor {
  player_id: string;
  display_name: string;
  role: string;
  seat_index: number;
  token?: string;
}

interface ReplayInteraction {
  sequence?: number;
  event_type: string;
  sender?: { display_name?: string; name?: string };
  text?: string;
  move_label?: string;
}

interface ReplayFrame {
  revision: number;
  actor: ReplayActor | null;
  action_label: string;
  move: Record<string, unknown> | null;
  board_state: Record<string, unknown>;
  private_state: Record<string, unknown>;
  scores: Record<string, unknown>;
  engine_eval: number | null;
  interactions: ReplayInteraction[];
  created_at?: string;
}

interface ReviewCandidate {
  label: string;
  score: number;
  reason: string;
}

interface ReviewTurningPoint {
  revision: number;
  actor: string;
  action_label: string;
  eval_before: number | null;
  eval_after: number | null;
  delta: number | null;
  reason: string;
}

interface ReviewHighlight {
  revision: number;
  actor: string;
  action_label: string;
  eval_delta: number | null;
  reason: string;
}

interface ReviewImprovement {
  revision: number;
  actor: string;
  played_label: string;
  eval_drop: number;
  reason: string;
  candidates: ReviewCandidate[];
}

interface EngineCurvePoint {
  revision: number;
  eval: number;
  actor_name: string;
  action_label: string;
}

interface RoomReview {
  room_id: string;
  viewer_player_id: string;
  summary: string;
  ai_tip?: string;
  turning_points: ReviewTurningPoint[];
  highlights: ReviewHighlight[];
  improvements: ReviewImprovement[];
  engine_curve: EngineCurvePoint[];
  source: string;
  generated_at: string;
}

interface ReplayPayload {
  room_id: string;
  game_type: string;
  game_name: string;
  category: string;
  status: string;
  match_mode: string;
  match_mode_label: string;
  difficulty: string;
  difficulty_label: string;
  winner: string | null;
  winner_player_id: string | null;
  result: Record<string, unknown> | null;
  participants: ReplayActor[];
  viewer_player_id: string;
  spectating?: boolean;
  spectator_choices?: { id: string; name: string }[];
  supports_engine_eval: boolean;
  frame_count: number;
  frames: ReplayFrame[];
  review: RoomReview | null;
}

interface SavedRoomRow {
  room_id: string;
  game_type: string;
  game_name?: string;
  status: string;
  match_mode_label?: string;
  difficulty_label?: string;
  has_review?: boolean;
  winner?: string | null;
  participants?: { display_name: string }[];
  updated_at?: string;
}

function formatCell(cell: unknown): string {
  if (cell === null || cell === undefined || cell === '') return '';
  if (typeof cell === 'string') {
    if (cell === 'X') return '●';
    if (cell === 'O') return '○';
    if (cell.includes(':')) {
      const [side, piece] = cell.split(':');
      return `${side === 'r' || side === 'X' ? '红' : '黑'}${piece}`;
    }
    return cell.slice(0, 3);
  }
  return String(cell).slice(0, 3);
}

function BoardSnapshot({ frame }: { frame: ReplayFrame }) {
  const board = frame.board_state?.board;
  const lastMove = frame.board_state?.last_move as { row?: number; col?: number; to_row?: number; to_col?: number } | undefined;
  const hiRow = lastMove?.to_row ?? lastMove?.row;
  const hiCol = lastMove?.to_col ?? lastMove?.col;

  if (Array.isArray(board) && board.length > 0 && Array.isArray(board[0])) {
    const rows = board as unknown[][];
    const cols = rows[0].length;
    const cellSize = cols >= 15 ? 24 : cols >= 9 ? 34 : cols >= 7 ? 42 : 68;
    return (
      <div
        className="review-grid-board"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, ${cellSize}px)`,
          gap: '2px',
          background: '#cbd5e1',
          padding: '6px',
          borderRadius: '10px',
          width: 'fit-content',
          margin: '0 auto',
        }}
      >
        {rows.map((row, r) =>
          row.map((cell, c) => {
            const isLast = hiRow === r && hiCol === c;
            const text = formatCell(cell);
            const isX = cell === 'X' || (typeof cell === 'string' && cell.startsWith('r:'));
            return (
              <div
                key={`${r}-${c}`}
                style={{
                  width: `${cellSize}px`,
                  height: `${cellSize}px`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: isLast ? '#fef08a' : '#f8fafc',
                  color: isX ? '#b91c1c' : '#1e293b',
                  fontWeight: 700,
                  fontSize: cols >= 15 ? '12px' : cols >= 9 ? '13px' : '22px',
                  borderRadius: '4px',
                  border: isLast ? '2px solid #eab308' : '1px solid #e2e8f0',
                }}
              >
                {text}
              </div>
            );
          }),
        )}
      </div>
    );
  }

  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px' }}>
      <h4 style={{ margin: '0 0 8px' }}>公开局面摘要</h4>
      {Object.keys(frame.scores || {}).length > 0 && (
        <pre style={{ margin: '0 0 8px', fontSize: '12px', overflowX: 'auto' }}>
          {JSON.stringify(frame.scores, null, 2)}
        </pre>
      )}
      <pre style={{ margin: 0, fontSize: '12px', maxHeight: '240px', overflow: 'auto' }}>
        {JSON.stringify(frame.board_state, null, 2)}
      </pre>
      {Object.keys(frame.private_state || {}).length > 0 && (
        <>
          <h4 style={{ margin: '12px 0 6px' }}>当前视角私有信息</h4>
          <pre style={{ margin: 0, fontSize: '12px', maxHeight: '160px', overflow: 'auto' }}>
            {JSON.stringify(frame.private_state, null, 2)}
          </pre>
        </>
      )}
    </div>
  );
}

function EvalCurve({
  curve,
  activeRevision,
  onSelect,
}: {
  curve: EngineCurvePoint[];
  activeRevision: number;
  onSelect: (revision: number) => void;
}) {
  if (curve.length < 2) return null;
  const width = 460;
  const height = 92;
  const pad = 10;
  const xFor = (i: number) => pad + (i / (curve.length - 1)) * (width - pad * 2);
  const yFor = (val: number) => pad + ((100 - Math.max(-100, Math.min(100, val))) / 200) * (height - pad * 2);
  const points = curve.map((pt, i) => `${xFor(i).toFixed(1)},${yFor(pt.eval).toFixed(1)}`).join(' ');
  return (
    <div style={{ marginTop: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#475569', marginBottom: '4px' }}>
        <span>引擎评分曲线（点击节点跳转回合）</span>
        <span>+100 先手优势 / -100 后手优势</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: '92px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
        <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="#cbd5e1" strokeDasharray="4 3" />
        <polyline fill="none" stroke="#2563eb" strokeWidth="2" points={points} />
        {curve.map((pt, i) => {
          const active = pt.revision === activeRevision;
          return (
            <circle
              key={pt.revision}
              cx={xFor(i)}
              cy={yFor(pt.eval)}
              r={active ? 5 : 3.5}
              fill={active ? '#dc2626' : '#2563eb'}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect(pt.revision)}
            >
              <title>{`第 ${pt.revision} 步（${pt.actor_name}：${pt.action_label}）评分 ${pt.eval}`}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

function HistoryList() {
  const [rooms, setRooms] = useState<SavedRoomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'SmallGame with LLM · 对局记录与复盘';
    fetch('/api/reviews', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`加载失败（${res.status}）`))))
      .then((data) => setRooms(data.rooms || []))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', padding: '24px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px' }}>
        <div>
          <a href="/" style={{ textDecoration: 'none', color: 'var(--sg-brand)', fontWeight: 600 }}>← 返回游戏大厅</a>
          <h1 style={{ margin: '8px 0 4px', color: 'var(--sg-ink)' }}>对局记录与 AI 复盘</h1>
          <p style={{ margin: 0, color: 'var(--sg-ink-muted)' }}>从已保存的完赛对局中重新打开逐步回放与复盘报告。</p>
        </div>
        <ThemeSwitcher />
      </header>
      {loading && <p role="status">正在读取已保存对局…</p>}
      {error && <p role="alert" style={{ color: '#dc2626' }}>{error}</p>}
      {!loading && !error && rooms.length === 0 && (
        <p style={{ color: '#64748b' }}>暂无已结束的对局记录，完成一局游戏后即可在此复盘。</p>
      )}
      <div style={{ display: 'grid', gap: '12px' }}>
        {rooms.map((item) => (
          <article
            key={item.room_id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
            }}
          >
            <div>
              <strong>{item.game_name || item.game_type}</strong>
              <span style={{ marginLeft: '8px', fontSize: '12px', color: '#64748b' }}>
                {item.room_id} · {item.match_mode_label || '人机陪玩'} · {item.difficulty_label || '休闲'}
              </span>
              <div style={{ fontSize: '13px', color: '#475569', marginTop: '4px' }}>
                {(item.participants || []).map((p) => p.display_name).join(' vs ')}
                {item.has_review && (
                  <span style={{ marginLeft: '8px', color: '#16a34a', fontWeight: 600 }}>✓ 已生成复盘</span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <a
                href={`/?room=${encodeURIComponent(item.room_id)}`}
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', textDecoration: 'none', color: '#334155' }}
              >
                查看房间
              </a>
              <a
                href={`/?review=${encodeURIComponent(item.room_id)}`}
                style={{ padding: '8px 14px', borderRadius: '8px', background: '#2563eb', color: '#fff', textDecoration: 'none', fontWeight: 600 }}
              >
                打开复盘 →
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function ReviewWorkspace({ roomId }: { roomId?: string }) {
  const [replay, setReplay] = useState<ReplayPayload | null>(null);
  const [review, setReview] = useState<RoomReview | null>(null);
  const [perspective, setPerspective] = useState('');
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(Boolean(roomId));
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!roomId) return;
    document.title = `SmallGame with LLM · 复盘 ${roomId}`;
    setLoading(true);
    setError('');
    const qs = perspective ? `?perspective=${encodeURIComponent(perspective)}` : '';
    fetch(`/api/rooms/${encodeURIComponent(roomId)}/replay${qs}`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || `加载复盘失败（${res.status}）`);
        return data.replay as ReplayPayload;
      })
      .then((data) => {
        setReplay(data);
        setReview(data.review);
        setStepIdx(Math.max(0, data.frames.length - 1));
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [roomId, perspective]);

  useEffect(() => {
    if (!playing || !replay) return;
    const timer = setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= replay.frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 900);
    return () => clearInterval(timer);
  }, [playing, replay]);

  const activeFrame = useMemo(
    () => (replay && replay.frames[stepIdx]) || null,
    [replay, stepIdx],
  );

  if (!roomId) {
    return <HistoryList />;
  }

  const jumpToRevision = (revision: number) => {
    if (!replay) return;
    const idx = replay.frames.findIndex((f) => f.revision === revision);
    if (idx >= 0) {
      setPlaying(false);
      setStepIdx(idx);
    }
  };

  const handleGenerateReview = async (force = false) => {
    setGenerating(true);
    setError('');
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ force, perspective: perspective || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || `生成复盘失败（${res.status}）`);
      setReview(data.review as RoomReview);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成复盘失败');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '20px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <a href="/" style={{ textDecoration: 'none', color: 'var(--sg-brand)', fontWeight: 600 }}>← 大厅</a>
          <a href="/?history=1" style={{ textDecoration: 'none', color: 'var(--sg-ink-secondary)' }}>对局记录</a>
          <h1 style={{ margin: 0, fontSize: '20px', color: 'var(--sg-ink)' }}>
            {replay ? `${replay.game_name} · 复盘回放` : `复盘 ${roomId}`}
          </h1>
          {replay && (
            <span style={{ fontSize: '12px', background: 'var(--sg-brand-soft)', color: 'var(--sg-brand-strong)', padding: '4px 8px', borderRadius: '999px', fontWeight: 600 }}>
              {replay.match_mode_label} · {replay.difficulty_label}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <ThemeSwitcher compact />
        </div>
        {replay?.spectator_choices && replay.spectator_choices.length > 1 && (
          <label style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            视角：
            <select value={perspective || replay.viewer_player_id} onChange={(e) => setPerspective(e.target.value)}>
              {replay.spectator_choices.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        )}
      </header>

      {loading && <p role="status">正在加载对局快照…</p>}
      {error && <div role="alert" style={{ padding: '10px 14px', background: '#fef2f2', color: '#b91c1c', borderRadius: '8px', marginBottom: '12px' }}>{error}</div>}

      {replay && activeFrame && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(340px, 1.15fr) minmax(320px, 1fr)', gap: '20px', alignItems: 'start' }}>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <strong>
                第 {activeFrame.revision} 步 / 共 {Math.max(0, replay.frame_count - 1)} 步
              </strong>
              <span id="replayStepLabel" style={{ fontSize: '13px', color: '#334155' }}>
                {activeFrame.actor ? `${activeFrame.actor.display_name}：${activeFrame.action_label}` : activeFrame.action_label}
              </span>
            </div>

            <BoardSnapshot frame={activeFrame} />

            {activeFrame.engine_eval !== null && (
              <div style={{ marginTop: '12px', fontSize: '13px', color: '#334155', display: 'flex', justifyContent: 'space-between' }}>
                <span>引擎局面评分（先手视角）：<strong>{activeFrame.engine_eval > 0 ? `+${activeFrame.engine_eval}` : activeFrame.engine_eval}</strong></span>
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '14px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => { setPlaying(false); setStepIdx(0); }} disabled={stepIdx === 0}>⏮ 开局</button>
              <button type="button" onClick={() => { setPlaying(false); setStepIdx((s) => Math.max(0, s - 1)); }} disabled={stepIdx === 0}>◀ 上一步</button>
              <button type="button" onClick={() => {
                if (stepIdx >= replay.frames.length - 1) setStepIdx(0);
                setPlaying((p) => !p);
              }}>
                {playing ? '⏸ 暂停' : '▶ 自动回放'}
              </button>
              <button type="button" onClick={() => { setPlaying(false); setStepIdx((s) => Math.min(replay.frames.length - 1, s + 1)); }} disabled={stepIdx >= replay.frames.length - 1}>下一步 ▶</button>
              <button type="button" onClick={() => { setPlaying(false); setStepIdx(replay.frames.length - 1); }} disabled={stepIdx >= replay.frames.length - 1}>终局 ⏭</button>
              <input
                type="range"
                aria-label="回放进度"
                min={0}
                max={Math.max(0, replay.frames.length - 1)}
                value={stepIdx}
                onChange={(e) => { setPlaying(false); setStepIdx(Number(e.target.value)); }}
                style={{ flex: 1, minWidth: '120px' }}
              />
            </div>

            {review && review.engine_curve.length >= 2 && (
              <EvalCurve curve={review.engine_curve} activeRevision={activeFrame.revision} onSelect={jumpToRevision} />
            )}

            {activeFrame.interactions.length > 0 && (
              <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: '1px solid #e2e8f0' }}>
                <strong style={{ fontSize: '13px' }}>本步互动与事件</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '13px', color: '#475569' }}>
                  {activeFrame.interactions.map((ev, i) => (
                    <li key={i}>
                      <strong>{ev.sender?.display_name || ev.sender?.name || '系统'}</strong>：
                      {ev.move_label ? `[${ev.move_label}] ` : ''}{ev.text || ev.event_type}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '18px' }}>AI 复盘报告</h2>
              <button
                id="generateReviewButton"
                type="button"
                disabled={generating || replay.status === 'playing'}
                onClick={() => void handleGenerateReview(Boolean(review))}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#2563eb',
                  color: '#fff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {generating ? '分析中…' : review ? '重新生成复盘' : '生成 AI 复盘'}
              </button>
            </div>

            {!review && (
              <p style={{ color: '#64748b', fontSize: '14px' }}>
                {replay.status === 'playing'
                  ? '对局仍在进行中，完赛后即可生成完整复盘报告。'
                  : '点击上方按钮生成本局转折点、精彩操作、改进建议及候选着法分析。'}
              </p>
            )}

            {review && (
              <div id="reviewReportBody" style={{ display: 'grid', gap: '14px' }}>
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                    {review.source === 'ai' ? 'AI 深度复盘' : '引擎与规则复盘'}
                  </div>
                  <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6 }}>{review.summary}</p>
                  {review.ai_tip && (
                    <p style={{ margin: '8px 0 0', fontSize: '13px', color: '#1d4ed8' }}>建议：{review.ai_tip}</p>
                  )}
                </div>

                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: '15px' }}>关键转折点</h3>
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {review.turning_points.map((tp, i) => (
                      <div key={i} style={{ padding: '10px', border: '1px solid #fde68a', background: '#fffbeb', borderRadius: '8px', fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>第 {tp.revision} 步 · {tp.actor}（{tp.action_label}）</strong>
                          <button type="button" className="review-jump-btn" onClick={() => jumpToRevision(tp.revision)}>
                            定位第 {tp.revision} 步
                          </button>
                        </div>
                        <p style={{ margin: '6px 0 0', color: '#78350f' }}>{tp.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: '15px' }}>精彩操作</h3>
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {review.highlights.map((hl, i) => (
                      <div key={i} style={{ padding: '10px', border: '1px solid #bbf7d0', background: '#f0fdf4', borderRadius: '8px', fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>第 {hl.revision} 步 · {hl.actor}（{hl.action_label}）</strong>
                          <button type="button" className="review-jump-btn" onClick={() => jumpToRevision(hl.revision)}>
                            定位第 {hl.revision} 步
                          </button>
                        </div>
                        <p style={{ margin: '6px 0 0', color: '#14532d' }}>{hl.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: '15px' }}>改进建议与候选行动</h3>
                  <div style={{ display: 'grid', gap: '10px' }}>
                    {review.improvements.map((imp, i) => (
                      <div key={i} style={{ padding: '10px', border: '1px solid #fecaca', background: '#fef2f2', borderRadius: '8px', fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>第 {imp.revision} 步 · {imp.actor}（实战：{imp.played_label}）</strong>
                          <button type="button" className="review-jump-btn" onClick={() => jumpToRevision(imp.revision)}>
                            定位第 {imp.revision} 步
                          </button>
                        </div>
                        <p style={{ margin: '6px 0 0', color: '#7f1d1d' }}>{imp.reason}</p>
                        {imp.candidates.length > 0 && (
                          <ul style={{ margin: '8px 0 0', paddingLeft: '18px', color: '#334155' }}>
                            {imp.candidates.map((c, ci) => (
                              <li key={ci}>
                                <strong>{c.label}</strong>（评分 {c.score > 0 ? `+${c.score}` : c.score}）：{c.reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
