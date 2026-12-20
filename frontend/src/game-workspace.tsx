import { memo, useEffect, useState } from 'react';
import { GameLayout } from './game-layout';
import { GameLive2DStage } from './game-live2d';

const StableGameLayout = memo(GameLayout);
let controllerStartup: Promise<void> | null = null;

function stylesheet(href: string) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}

function script(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = src;
    element.async = false;
    element.onload = () => resolve();
    element.onerror = () => reject(new Error(`游戏组件加载失败：${src}`));
    document.body.append(element);
  });
}

function startGameController(): Promise<void> {
  if (controllerStartup) return controllerStartup;
  // The existing board modules manage only the game surface. The React
  // layout is mounted first so all of their stable element IDs are present.
  // Do not reconcile the board's imperative children while a game is active.
  stylesheet('/static/styles.css?v=0.9.64');
  stylesheet('/static/games/checkers.css?v=0.1.0');
  stylesheet('/static/unified.css?v=1.0.0');
  controllerStartup = (async () => {
    await script('/static/game_ui_registry.js?v=0.9.1');
    await script('/static/games/liars_dice.js?v=0.1.20');
    await script('/static/app.js?v=0.9.92');
  })();
  return controllerStartup;
}

export function GameWorkspace() {
  const [error, setError] = useState('');
  useEffect(() => {
    document.title = 'SmallGame with LLM · 游戏对局';
    void startGameController().catch((failure: Error) => setError(failure.message));
  }, []);
  return <>
    <StableGameLayout />
    <GameLive2DStage />
    {error && <div role="alert">{error} <a href="/">返回游戏大厅</a></div>}
  </>;
}
