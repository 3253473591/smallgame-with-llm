export type ThemeId = 'emerald' | 'sakura' | 'sketch';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  shortLabel: string;
}

export const THEMES: ThemeMeta[] = [
  { id: 'emerald', label: '墨绿暖金', shortLabel: '墨绿' },
  { id: 'sakura', label: '粉紫柔和', shortLabel: '粉紫' },
  { id: 'sketch', label: '蓝粉手绘', shortLabel: '蓝粉' },
];

export interface ComfortPrefs {
  sound: boolean;
  singleClickMove: boolean;
  drawerDocked: boolean;
}

const THEME_KEY = 'smallgame.theme';
const PREFS_KEY = 'smallgame.prefs';
const VALID_THEMES = new Set<ThemeId>(['emerald', 'sakura', 'sketch']);

const DEFAULT_PREFS: ComfortPrefs = {
  sound: false,
  singleClickMove: false,
  drawerDocked: true,
};

export function getSavedTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_KEY) as ThemeId | null;
    if (raw && VALID_THEMES.has(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'emerald';
}

export function applyTheme(theme: ThemeId): void {
  const safe: ThemeId = VALID_THEMES.has(theme) ? theme : 'emerald';
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = safe;
  }
  try {
    localStorage.setItem(THEME_KEY, safe);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smallgame:theme-change', { detail: { theme: safe } }));
  }
}

export function initTheme(): ThemeId {
  const theme = getSavedTheme();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
  return theme;
}

export function getComfortPrefs(): ComfortPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ComfortPrefs>;
      return {
        sound: Boolean(parsed.sound),
        singleClickMove: Boolean(parsed.singleClickMove),
        drawerDocked: parsed.drawerDocked !== undefined ? Boolean(parsed.drawerDocked) : DEFAULT_PREFS.drawerDocked,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_PREFS };
}

export function saveComfortPrefs(patch: Partial<ComfortPrefs>): ComfortPrefs {
  const next = { ...getComfortPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smallgame:prefs-change', { detail: next }));
    // Mirror flags onto body dataset for legacy JS/CSS awareness
    document.body.dataset.singleClickMove = next.singleClickMove ? '1' : '0';
  }
  return next;
}

export function playTurnChime(): void {
  const prefs = getComfortPrefs();
  if (!prefs.sound || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08); // A5
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => { void ctx.close(); }, 320);
  } catch {
    // ignore audio block errors
  }
}
