import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';

const root = createRoot(document.getElementById('root')!);
const query = new URLSearchParams(location.search);

if (query.get('game') === 'draw_guess') {
  void import('./draw-workspace').then(({DrawWorkspace}) => root.render(<DrawWorkspace />));
} else if (query.has('game') || query.has('room') || query.has('history')) {
  void import('./game-workspace').then(({GameWorkspace}) => root.render(<GameWorkspace />));
} else {
  void import('./lobby').then(({default: Lobby}) => root.render(<StrictMode><Lobby /></StrictMode>));
}
