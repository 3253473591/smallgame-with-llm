import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import './theme/tokens.css';
import './theme/components.css';
import { initTheme } from './theme/theme';

initTheme();

const root = createRoot(document.getElementById('root')!);
const query = new URLSearchParams(location.search);

if (query.get('game') === 'draw_guess') {
  void import('./draw-workspace').then(({DrawWorkspace}) => root.render(<DrawWorkspace />));
} else if (query.has('review') || query.has('history')) {
  const reviewRoomId = query.get('review') || undefined;
  void import('./review-workspace').then(({ReviewWorkspace}) =>
    root.render(<StrictMode><ReviewWorkspace roomId={reviewRoomId} /></StrictMode>),
  );
} else if (query.has('game') || query.has('room')) {
  void import('./game-workspace').then(({GameWorkspace}) => root.render(<GameWorkspace />));
} else {
  void import('./lobby').then(({default: Lobby}) => root.render(<StrictMode><Lobby /></StrictMode>));
}
