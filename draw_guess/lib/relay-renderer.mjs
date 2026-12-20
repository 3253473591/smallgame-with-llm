import {createCanvas,loadImage} from '@napi-rs/canvas';
import {paint,W,H} from '../public/drawing.mjs';

// Render privately on the server: another player's drawing never has to visit the human's browser.
export async function renderRelayDrawing(shapes){
  const images=new Map();
  for(const shape of shapes){
    if(shape.type==='image'&&!images.has(shape.dataUrl)){
      images.set(shape.dataUrl,await loadImage(Buffer.from(shape.dataUrl.split(',')[1],'base64')));
    }
  }
  const canvas=createCanvas(W,H);
  paint(canvas,shapes,{imageLoader:dataUrl=>images.get(dataUrl)});
  return canvas.toDataURL('image/png');
}
