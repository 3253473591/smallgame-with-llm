import { memo, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { DrawLayout } from './draw-layout';
import { ThemeSwitcher } from './theme/theme-switcher';

const StableDrawLayout = memo(DrawLayout);
let startup: Promise<void> | undefined;

function loadDrawingEngine() {
  if (startup) return startup;
  for (const href of ['/style.css', '/avatar.css', '/fonts.css', '/relay.css', '/unified.css']) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = href;
    document.head.append(style);
  }
  startup = new Promise<void>((resolve, reject) => {
    const engine = () => {
      const script = document.createElement('script');
      script.type = 'module';
      script.src = '/app.mjs';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('绘画游戏组件未能加载'));
      document.body.append(script);
    };
    const core = document.createElement('script');
    core.src = '/vendor/live2dcubismcore.min.js';
    core.onload = engine;
    // Core is optional. The existing renderer handles missing assets and
    // game rules, settings and MCP clients remain available.
    core.onerror = engine;
    document.head.append(core);
  });
  return startup;
}

export function DrawWorkspace() {
  const [error, setError] = useState('');
  const [themeHost, setThemeHost] = useState<HTMLElement | null>(null);
  const [focusMode, setFocusMode] = useState(false);

  useEffect(() => {
    document.title = 'SmallGame with LLM · 你画我猜';
    setThemeHost(document.getElementById('drawThemeHost'));
    void loadDrawingEngine().catch((failure: Error) => setError(failure.message));
  }, []);

  useEffect(() => {
    document.body.classList.toggle('dg-focus-draw', focusMode);
    const btn = document.getElementById('focusDrawButton');
    if (btn) {
      btn.setAttribute('aria-pressed', focusMode ? 'true' : 'false');
      btn.textContent = focusMode ? '⤡ 退出专注' : '⤢ 专注画图';
    }
    return () => {
      document.body.classList.remove('dg-focus-draw');
    };
  }, [focusMode]);

  useEffect(() => {
    const onFocusBtn = () => setFocusMode((v) => !v);
    const btn = document.getElementById('focusDrawButton');
    btn?.addEventListener('click', onFocusBtn);

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (e.key === 'Escape' && focusMode) {
        setFocusMode(false);
        return;
      }
      if (typing) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        document.getElementById('undoButton')?.click();
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        document.getElementById('redoButton')?.click();
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        setFocusMode((v) => !v);
      } else if (key === 'b') {
        (document.querySelector('[data-tool="pen"]') as HTMLElement | null)?.click();
      } else if (key === 'e') {
        document.getElementById('eraserButton')?.click();
      } else if (e.key === '[' || e.key === ']') {
        const slider = document.getElementById('brushSize') as HTMLInputElement | null;
        if (slider) {
          const cur = Number(slider.value) || 5;
          const next = Math.max(1, Math.min(45, cur + (e.key === ']' ? 2 : -2)));
          slider.value = String(next);
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      btn?.removeEventListener('click', onFocusBtn);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [focusMode]);

  return <>
    <StableDrawLayout />
    {themeHost && createPortal(<ThemeSwitcher compact />, themeHost)}
    {error && <div role="alert">{error} <a href="/">返回游戏大厅</a></div>}
  </>;
}
