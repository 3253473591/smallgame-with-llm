import { memo, useEffect, useState } from 'react';
import { DrawLayout } from './draw-layout';

const StableDrawLayout = memo(DrawLayout);
let startup: Promise<void> | undefined;

function loadDrawingEngine() {
  if (startup) return startup;
  for (const href of ['/style.css', '/avatar.css', '/fonts.css', '/relay.css']) {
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
  useEffect(() => {
    document.title = 'SmallGame with LLM · 你画我猜';
    void loadDrawingEngine().catch((failure: Error) => setError(failure.message));
  }, []);
  return <>
    <StableDrawLayout />
    {error && <div role="alert">{error} <a href="/">返回游戏大厅</a></div>}
  </>;
}
