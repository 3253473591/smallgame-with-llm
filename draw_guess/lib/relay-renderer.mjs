import {createCanvas,Image} from '@napi-rs/canvas';
import {paint,setImageLoader,W,H} from '../public/drawing.mjs';

setImageLoader(dataUrl=>{
  const match=/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl||'');
  if(!match)return null;
  const img=new Image();
  img.src=Buffer.from(match[1],'base64');
  return img;
});

// Render privately on the server: another player's drawing never has to visit the human's browser.
export function renderRelayDrawing(shapes){const canvas=createCanvas(W,H);paint(canvas,shapes);return canvas.toDataURL('image/png');}
