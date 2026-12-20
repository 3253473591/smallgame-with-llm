import { useEffect, useRef, useState } from 'react';

interface Player {
  id: string;
  name: string;
  provider: string;
  model: string;
  baseUrl: string;
  enabled: boolean;
  hasKey: boolean;
  color: string;
  replyMode: string;
  reasoningEffort: string;
  timeoutSeconds: number;
  characterId: string;
  characterChoice: string;
  apiKey?: string;
  clearKey?: boolean;
}

interface Character {
  id: string;
  name: string;
  title: string;
  modelUrl: string;
  portraitUrl?: string;
  motion: Record<string, number>;
  personality: string;
  color: string;
  lines: Record<string, string>;
}

interface AiConfig {
  players: Player[];
  characters: Character[];
  presets: Record<string, {label: string; baseUrl: string; model: string; hint?: string}>;
  avatarAssets: {core: boolean; models: boolean};
  openrouter: {hasKey: boolean};
  maxConfiguredPlayers: number;
}

interface CharacterView {
  load(): Promise<unknown>;
  setState(state: string): void;
  destroy(): void;
}

interface AvatarModule {
  CharacterView: new (canvas: HTMLCanvasElement, options: Record<string, unknown>) => CharacterView;
}

let corePromise: Promise<void> | undefined;

function loadCore(): Promise<void> {
  if (!corePromise) corePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/ai-assets/vendor/live2dcubismcore.min.js';
    script.onload = () => resolve();
    script.onerror = () => { corePromise = undefined; script.remove(); reject(new Error('Live2D Core 加载失败')); };
    document.head.append(script);
  });
  return corePromise;
}

export function CharacterPreview({character, assetsReady, state = 'idle'}: {
  character: Character; assetsReady: boolean; state?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<CharacterView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    setFailed(false);
    if (!assetsReady) return;
    void (async () => {
      try {
        await loadCore();
        const moduleUrl = '/ai-assets/avatar-runtime.mjs';
        const runtime: AvatarModule = await import(/* @vite-ignore */ moduleUrl);
        if (disposed || !canvas.current) return;
        const instance = new runtime.CharacterView(canvas.current, {
          modelUrl: character.modelUrl, motion: character.motion, framing: 'portrait',
          onError: () => { if (!disposed) setFailed(true); },
        });
        view.current = instance;
        instance.setState(state);
        await instance.load();
      } catch {
        if (!disposed) setFailed(true);
      }
    })();
    return () => { disposed = true; view.current?.destroy(); view.current = null; };
  }, [character.id, character.modelUrl, assetsReady]);
  useEffect(() => { view.current?.setState(state); }, [state]);
  return (
    <div className="character-preview" style={{background: `${character.color}15`}}>
      {!assetsReady || failed ? (
        character.portraitUrl ? <img src={character.portraitUrl} alt={character.name} /> :
          <span className="character-placeholder" style={{color: character.color}}>{character.name.charAt(0)}</span>
      ) : <canvas ref={canvas} aria-label={`${character.name} Live2D`} />}
    </div>
  );
}

async function aiRequest<T>(operation: string, data?: unknown): Promise<T> {
  const response = await fetch(`/api/ai/${operation}`, data === undefined ? undefined : {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Game-Request': '1'},
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || result.detail || 'AI 设置操作失败');
  return result;
}

export function AiSettings() {
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [selected, setSelected] = useState('');
  const [key, setKey] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[]>([]);

  async function refresh() {
    const next = await aiRequest<AiConfig>('config');
    setConfig(next);
    setPlayers(next.players);
    setSelected((previous) => next.players.some((player) => player.id === previous) ? previous : next.players[0]?.id ?? '');
  }
  useEffect(() => { void refresh().catch((error: Error) => setNotice(error.message)); }, []);

  const player = players.find((item) => item.id === selected);
  const character = config?.characters.find((item) => item.id === player?.characterId);
  function update(patch: Partial<Player>) {
    setPlayers((current) => current.map((item) => item.id === selected ? {...item, ...patch} : item));
  }
  async function act(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setNotice('');
    try { await operation(); } catch (error) { setNotice(error instanceof Error ? error.message : '操作失败'); }
    finally { setBusy(false); }
  }
  async function save() {
    const result = await aiRequest<{players: Player[]}>('config', {players});
    setPlayers(result.players);
    setNotice('AI 设置已保存');
  }

  return <section className="ai-settings">
    <div className="section-heading"><div><h1>AI 角色与接口</h1><p className="muted">选择参与游戏的模型、设置接口与角色。</p></div></div>
    {notice && <p className="settings-notice" role="status">{notice}</p>}
    {!config && <button className="action-button" onClick={() => act(refresh)} disabled={busy}>重新加载配置</button>}
    {config && <div className="ai-settings-grid">
      <aside className="player-list">
        <h2>AI 选手</h2>
        {players.map((item) => <button key={item.id} className={selected === item.id ? 'active' : ''}
          onClick={() => {setSelected(item.id); setModels([]);}}>
          <i style={{background: item.color}} /><span>{item.name}<small>{item.model}</small></span><span>{item.enabled ? '启用' : ''}</span>
        </button>)}
        <button disabled={players.length >= config.maxConfiguredPlayers || busy} onClick={() => {
          const id = `profile-${crypto.randomUUID().slice(0, 8)}`;
          setPlayers((current) => [...current, {id,name:'新选手',provider:'compatible',model:'',baseUrl:'',enabled:false,hasKey:false,color:'#678d82',replyMode:'fast',reasoningEffort:'auto',timeoutSeconds:180,characterId:'none',characterChoice:'none'}]);
          setSelected(id);
        }}>＋ 添加 AI</button>
      </aside>
      <div className="settings-panel">
        <div className="settings-group">
          <h2>OpenRouter 统一 Key</h2>
          <div className="settings-row">
            <input type="password" autoComplete="off" aria-label="OpenRouter API Key" value={key}
              onChange={(event) => setKey(event.target.value)} placeholder={config.openrouter.hasKey ? '已保存密钥' : '填写统一密钥'} />
            <button className="action-button" disabled={busy || !key.trim()} onClick={() => act(async () => {
              await aiRequest('openrouter-key', {apiKey: key}); setKey(''); await refresh(); setNotice('统一 Key 已保存');
            })}>保存</button>
            <button disabled={busy || !config.openrouter.hasKey} onClick={() => act(async () => {
              await aiRequest('openrouter-key', {clear: true}); await refresh(); setNotice('统一 Key 已清除');
            })}>清除</button>
          </div>
        </div>
        {player && <div className="settings-group">
          <div className="section-heading"><h2>{player.name}</h2><label className="toggle"><input type="checkbox" checked={player.enabled} onChange={(e) => update({enabled:e.target.checked})} /> 启用</label></div>
          <div className="player-config">
            <div className="form-fields">
              <label>选手名称<input value={player.name} onChange={(e) => update({name:e.target.value})} /></label>
              <label>接入方式<select value={player.provider} onChange={(e) => {
                const provider=e.target.value, preset=config.presets[provider];
                update({provider, baseUrl:preset.baseUrl, model:preset.model, apiKey:''}); setModels([]);
              }}>{Object.entries(config.presets).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}</select></label>
              <label>Base URL<input value={player.baseUrl} onChange={(e) => update({baseUrl:e.target.value})} /></label>
              <label>{player.provider==='mcp' ? 'MCP 连接密钥' : 'API Key'}<input type="password" autoComplete="off" value={player.apiKey ?? ''} placeholder={player.hasKey ? '已保存密钥' : '输入密钥'} onChange={(e) => update({apiKey:e.target.value,clearKey:false})} /></label>
              <label className="toggle"><input type="checkbox" checked={!!player.clearKey} onChange={(e) => update({clearKey:e.target.checked})} /> 清除该选手的密钥</label>
              <label>模型 ID<input list="ai-models" value={player.model} onChange={(e) => update({model:e.target.value})} /><datalist id="ai-models">{models.map((model) => <option key={model} value={model} />)}</datalist></label>
              <button disabled={busy || ['mcp','codex'].includes(player.provider)} onClick={() => act(async () => {
                const result = await aiRequest<{models: (string | {id: string})[]}>('model-list', player);
                setModels(result.models.map((model) => typeof model === 'string' ? model : model.id));
                setNotice(`已获取 ${result.models.length} 个模型`);
              })}>获取模型列表</button>
              <label>回复方式<select value={player.replyMode} onChange={(e) => update({replyMode:e.target.value})}><option value="fast">快速</option><option value="thinking">思考</option></select></label>
              <label>角色<select value={player.characterId} onChange={(e) => update({characterId:e.target.value})}><option value="none">无角色</option>{config.characters.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.title}</option>)}</select></label>
              <label>思考强度<select value={player.reasoningEffort} onChange={(e) => update({reasoningEffort:e.target.value})}>
                {Object.entries({auto:'自动快速档',default:'平台默认',none:'关闭思考',enabled:'开启思考',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最大',ultra:'超强'}).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>最长等待（秒）<select value={player.timeoutSeconds} onChange={(e) => update({timeoutSeconds:Number(e.target.value)})}>{[60,120,150,180,300,600].map((seconds) => <option key={seconds} value={seconds}>{seconds}</option>)}</select></label>
            </div>
            {character && <div className="role-panel">
              <CharacterPreview character={character} assetsReady={config.avatarAssets.core} />
              <h3>{character.name} · {character.title}</h3>
              <p>{character.personality}</p>
            </div>}
          </div>
          <div className="settings-row">
            <button className="action-button" disabled={busy} onClick={() => act(save)}>保存全部 AI 设置</button>
            <button disabled={busy} onClick={() => act(async () => {
              const result = await aiRequest('test', {id: player.id});
              setNotice(`验证完成：${JSON.stringify(result)}`);
            })}>验证已保存模型</button>
            <button disabled={busy || players.length <= 1} onClick={() => {
              setPlayers((current) => current.filter((item) => item.id !== selected));
              setSelected(players.find((item) => item.id !== selected)?.id ?? '');
              setNotice('选手已从编辑列表移除，保存后生效');
            }}>移除选手</button>
          </div>
        </div>}
      </div>
    </div>}
  </section>;
}
