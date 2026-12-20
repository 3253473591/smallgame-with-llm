import { useEffect, useState } from 'react';
import { applyTheme, getSavedTheme, THEMES, type ThemeId } from './theme';

export function useTheme(): [ThemeId, (next: ThemeId) => void] {
  const [theme, setTheme] = useState<ThemeId>(() => getSavedTheme());

  useEffect(() => {
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<{ theme: ThemeId }>).detail?.theme;
      if (next) setTheme(next);
    };
    window.addEventListener('smallgame:theme-change', onChange);
    return () => window.removeEventListener('smallgame:theme-change', onChange);
  }, []);

  const updateTheme = (next: ThemeId) => {
    setTheme(next);
    applyTheme(next);
  };

  return [theme, updateTheme];
}

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useTheme();
  return (
    <div
      className={`sg-theme-switcher${compact ? ' is-compact' : ''}`}
      role="group"
      aria-label="切换配色主题"
    >
      {THEMES.map((item) => (
        <button
          key={item.id}
          type="button"
          className="sg-theme-dot"
          aria-pressed={theme === item.id}
          title={`主题：${item.label}`}
          onClick={() => setTheme(item.id)}
        >
          <span className="sg-theme-swatch" data-swatch={item.id} aria-hidden="true" />
          <span className="sg-theme-label">{item.shortLabel}</span>
        </button>
      ))}
    </div>
  );
}
