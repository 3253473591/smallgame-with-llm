import { useEffect, useMemo, useState } from 'react';
import { getCatalog, getIdentity } from './api';
import { AiSettings } from './ai-settings';
import type { Catalog, Game, GameCategoryId, Identity, RoomSummary } from './types';
import './styles.css';

const marks: Record<GameCategoryId, string> = {
  board: '♞', card: '♠', dice: '⚄', tabletop: '▦', drawing: '✎', social_deduction: '✦',
};

const gameMarks: Record<string, string> = {
  tictactoe: '井', gomoku: '五', othello: '◐', connect4: '四', jungle: '兽',
  xiangqi: '帅', checkers: '●', chess: '♞', banqi: '炮', dots_boxes: '⠿',
  aeroplane_chess: '✈', chinese_checkers: '✳', bomb_plane: '✚', junqi: '军', go: '围',
  blackjack: 'A', uno: 'U', gandengyan: '◆', train_cards: '牌', doudizhu: '斗',
  guandan: '掼', zhajinhua: '♣', texas_holdem: '♠', ka_wu_xing: '五', mahjong: '中',
  four_color_tenhu: '十', four_color_jiuzhi: '九', four_color_qunhu: '胡',
  liars_dice: '⚄', yahtzee: '⚅', monopoly: '家', monopoly_plus: '富',
  rummikub: 'R', carcassonne: '城', gem_merchant: '◇', draw_guess: '✎',
};

const statusLabels: Record<string, string> = {
  playing: '进行中', pending: '待确认', waiting: '等待中', finished: '已结束',
  cancelled: '已取消', expired: '已过期',
};

function GameCard({ game }: { game: Game }) {
  const seats = game.allowed_player_counts;
  const count = seats.length === 1 ? `${seats[0]} 人` : `${seats[0]}–${seats.at(-1)} 人`;
  return (
    <a href={game.play_url} className={`game-card ${game.category}`}>
      <div className="game-mark" aria-hidden="true">{gameMarks[game.game_type] ?? marks[game.category]}</div>
      <div className="game-info">
        <h3>{game.display_name}</h3>
        <span>{count}{game.supports_npcs ? ' · 支持 NPC' : ''}</span>
      </div>
      <span className="game-arrow" aria-hidden="true">↗</span>
    </a>
  );
}

function RecentRoom({ room, catalog }: { room: RoomSummary; catalog: Catalog }) {
  const name = catalog.games.find((game) => game.game_type === room.game_type)?.display_name ?? room.game_type;
  const modeMeta = [room.match_mode_label, room.difficulty_label].filter(Boolean).join(' · ');
  const isFinished = room.status === 'finished' || room.status === 'archived';
  const href = isFinished
    ? `/?review=${encodeURIComponent(room.room_id)}`
    : `/?room=${encodeURIComponent(room.room_id)}`;
  return (
    <a className="recent-room" href={href}>
      <span>
        <strong>{name}{modeMeta ? ` · ${modeMeta}` : ''}</strong>
        <small>{room.participants?.map((seat) => seat.display_name).join(' · ')}</small>
      </span>
      <span className="room-state">{isFinished ? '复盘 →' : (statusLabels[room.status] ?? room.status)}</span>
    </a>
  );
}

export default function Lobby() {
  const [settings, setSettings] = useState(new URLSearchParams(location.search).get('view') === 'ai');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [category, setCategory] = useState<GameCategoryId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getCatalog(controller.signal)
      .then(setCatalog)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '游戏列表读取失败');
      });
    getIdentity(controller.signal)
      .then(setIdentity)
      .catch(() => { if (!controller.signal.aborted) setIdentity(null); });
    return () => controller.abort();
  }, [revision]);

  const filteredGames = useMemo(() => {
    const key = query.trim().toLocaleLowerCase();
    return (catalog?.games ?? []).filter((game) =>
      (category === 'all' || game.category === category) &&
      (!key || `${game.display_name} ${game.game_type}`.toLocaleLowerCase().includes(key)),
    );
  }, [catalog, category, query]);

  const label = catalog?.categories.find((item) => item.id === category)?.label ?? '全部游戏';
  const recent = identity?.rooms?.slice(0, 5) ?? [];

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="/"><span className="brand-icon">S</span><span>SmallGame<small>with LLM</small></span></a>
        <nav aria-label="游戏分类" className="category-nav">
          <button className={!settings && category === 'all' ? 'selected' : ''} onClick={() => {setSettings(false); setCategory('all');}}>
            <span className="nav-icon">▦</span>全部游戏<span className="nav-count">{catalog?.games.length ?? ''}</span>
          </button>
          {catalog?.categories.map((item) => (
            <button key={item.id} className={!settings && category === item.id ? 'selected' : ''}
              onClick={() => {setSettings(false); setCategory(item.id);}}>
              <span className="nav-icon">{marks[item.id]}</span>{item.label}
              <span className="nav-count">{catalog.games.filter((game) => game.category === item.id).length}</span>
            </button>
          ))}
          <button className={settings ? 'selected' : ''} onClick={() => setSettings(true)}><span className="nav-icon">✦</span>AI 角色与设置</button>
        </nav>
        <div className="sidebar-bottom">
          <a href="/chips"><span className="nav-icon">◈</span>筹码与成就</a>
          <a href="/?history=1"><span className="nav-icon">↻</span>对局记录</a>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <span className="local-status"><i /> 本地游戏大厅</span>
          <div className="header-user">
            {identity?.wallet && <a href="/chips" className="wallet">◈ {identity.wallet.balance.toLocaleString('zh-CN')}</a>}
            <span className="user-name">{identity?.human_name || '本地玩家'}</span>
          </div>
        </header>
        <div className="content">
          {settings ? <AiSettings /> : <>
          <section className="intro">
            <div><h1>今天想玩什么？</h1><p>挑选一款游戏，和 AI 一起享受对局。</p></div>
            <div className="intro-art" aria-hidden="true"><span>♞</span><span>⚄</span><span>♠</span></div>
          </section>
          <div className="catalog-heading">
            <div><h2>{label}</h2><span className="result-count">{catalog ? `${filteredGames.length} 款游戏` : ''}</span></div>
            <label className="search"><span aria-hidden="true">⌕</span><input type="search" aria-label="搜索游戏" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索游戏" /></label>
          </div>
          {error && <div role="alert" className="notice">{error}<button onClick={() => setRevision((value) => value + 1)}>重试</button></div>}
          {!catalog && !error && <p role="status" className="empty-state">正在加载游戏目录…</p>}
          {catalog && filteredGames.length === 0 && <p className="empty-state">{query ? '没有匹配的游戏' : '此分类的游戏正在开发中'}</p>}
          <section className="game-grid" aria-label={label}>
            {filteredGames.map((game) => <GameCard key={game.game_type} game={game} />)}
          </section>
          {catalog && recent.length > 0 && <section className="recent">
            <div className="section-heading"><h2>最近对局</h2><a href="/?history=1">全部记录 →</a></div>
            <div className="recent-list">{recent.map((room) => <RecentRoom key={room.room_id} room={room} catalog={catalog} />)}</div>
          </section>}
          </>}
        </div>
      </main>
    </div>
  );
}

