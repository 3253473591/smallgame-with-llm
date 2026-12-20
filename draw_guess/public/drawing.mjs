export const W = 1000, H = 650;

export class DrawingHistory {
  constructor(){this.operations=[];this.redoStack=[];}
  reset(){this.operations=[];this.redoStack=[];}
  stroke(length){this.operations.push({type:'stroke',length});this.redoStack=[];}
  push(shapes){this.operations.push({type:'snapshot',shapes:structuredClone(shapes)});this.redoStack=[];}
  clear(shapes){if(shapes.length){this.operations.push({type:'clear',shapes:structuredClone(shapes)});this.redoStack=[];}return [];}
  canUndo(){return this.operations.length>0;}
  canRedo(){return this.redoStack.length>0;}
  undo(shapes){
    const operation=this.operations.pop();
    if(!operation)return shapes;
    this.redoStack.push(structuredClone(shapes));
    if(operation.type==='clear'||operation.type==='snapshot')return structuredClone(operation.shapes);
    return shapes.slice(0,operation.length);
  }
  redo(shapes){
    const next=this.redoStack.pop();
    if(!next)return shapes;
    this.operations.push({type:'snapshot',shapes:structuredClone(shapes)});
    return structuredClone(next);
  }
}

export function shapeBounds(s) {
  if(!s)return {x:0,y:0,w:0,h:0};
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  if(s.type==='ellipse'){minX=s.x-s.rx;maxX=s.x+s.rx;minY=s.y-s.ry;maxY=s.y+s.ry;}
  else if(s.type==='rect'||s.type==='image'){minX=s.x??0;minY=s.y??0;maxX=minX+(s.w??W);maxY=minY+(s.h??H);}
  else if(s.type==='fill'){minX=s.x-8;maxX=s.x+8;minY=s.y-8;maxY=s.y+8;}
  else {
    for(const [x,y] of (s.points||[])){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}
  }
  if(!Number.isFinite(minX))return {x:0,y:0,w:0,h:0};
  const tx=s.transform?.tx||0,ty=s.transform?.ty||0;
  return {x:minX+tx,y:minY+ty,w:Math.max(1,maxX-minX),h:Math.max(1,maxY-minY)};
}

export function transformShape(s, delta={}) {
  const next=structuredClone(s);
  const b=shapeBounds(s);
  const prev=next.transform||{};
  const cx=delta.cx??prev.cx??(b.x+b.w/2);
  const cy=delta.cy??prev.cy??(b.y+b.h/2);
  next.transform={
    tx:Math.max(-1000,Math.min(1000,(prev.tx||0)+(delta.tx||0))),
    ty:Math.max(-650,Math.min(650,(prev.ty||0)+(delta.ty||0))),
    sx:Math.max(0.1,Math.min(10,(prev.sx??1)*(delta.sx??1))),
    sy:Math.max(0.1,Math.min(10,(prev.sy??1)*(delta.sy??1))),
    rotate:((prev.rotate||0)+(delta.rotate||0))%360,
    cx:Math.max(0,Math.min(W,cx)),
    cy:Math.max(0,Math.min(H,cy)),
  };
  return next;
}

function hexToRgba(hex){
  const clean=String(hex||'#202633').replace('#','');
  const full=clean.length===3?clean.split('').map(c=>c+c).join(''):clean.padEnd(6,'0');
  const num=parseInt(full.slice(0,6),16);
  const a=clean.length===8?parseInt(clean.slice(6,8),16):255;
  return [(num>>16)&255,(num>>8)&255,num&255,a];
}

function floodFillCanvas(ctx, x, y, fillHex, tolerance=36){
  const canvas=ctx.canvas;
  if(!canvas||!canvas.width||!canvas.height)return;
  const px=Math.max(0,Math.min(canvas.width-1,Math.round(x*canvas.width/W)));
  const py=Math.max(0,Math.min(canvas.height-1,Math.round(y*canvas.height/H)));
  const img=ctx.getImageData(0,0,canvas.width,canvas.height);
  const data=img.data,width=canvas.width,height=canvas.height;
  const startIdx=(py*width+px)*4;
  const sr=data[startIdx],sg=data[startIdx+1],sb=data[startIdx+2],sa=data[startIdx+3];
  const [fr,fg,fb,fa]=hexToRgba(fillHex);
  if(Math.abs(sr-fr)<4&&Math.abs(sg-fg)<4&&Math.abs(sb-fb)<4&&Math.abs(sa-fa)<4)return;
  const visited=new Uint8Array(width*height);
  const match=idx=>Math.abs(data[idx]-sr)<=tolerance&&Math.abs(data[idx+1]-sg)<=tolerance&&Math.abs(data[idx+2]-sb)<=tolerance&&Math.abs(data[idx+3]-sa)<=tolerance;
  const stack=[px,py];
  while(stack.length){
    const cy=stack.pop(),cx=stack.pop();
    const pos=cy*width+cx;
    if(visited[pos])continue;
    visited[pos]=1;
    const idx=pos*4;
    if(!match(idx))continue;
    data[idx]=fr;data[idx+1]=fg;data[idx+2]=fb;data[idx+3]=fa;
    if(cx>0&&!visited[pos-1])stack.push(cx-1,cy);
    if(cx+1<width&&!visited[pos+1])stack.push(cx+1,cy);
    if(cy>0&&!visited[pos-width])stack.push(cx,cy-1);
    if(cy+1<height&&!visited[pos+width])stack.push(cx,cy+1);
  }
  ctx.putImageData(img,0,0);
}

function drawSpray(ctx, s){
  const pts=s.points||[];
  const radius=Math.max(6,(s.width||8)*1.6);
  const density=Math.min(24,Math.max(8,Math.round(radius*1.1)));
  ctx.fillStyle=s.color||'#202633';
  for(let i=0;i<pts.length;i++){
    const [x,y]=pts[i];
    let seed=(Math.round(x*31)^Math.round(y*17)^(i*131))>>>0;
    for(let k=0;k<density;k++){
      seed=(seed*1664525+1013904223)>>>0;
      const angle=((seed&0xffff)/0xffff)*Math.PI*2;
      seed=(seed*1664525+1013904223)>>>0;
      const dist=Math.sqrt((seed&0xffff)/0xffff)*radius;
      ctx.fillRect(x+Math.cos(angle)*dist,y+Math.sin(angle)*dist,1.8,1.8);
    }
  }
}

const _imageCache = new Map();
export function setImageLoader(loader){_imageLoader=loader;}
let _imageLoader = null;

export async function normalizeExternalImage(dataUrl){
  const image=new Image();
  image.src=dataUrl;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=W;canvas.height=H;
  canvas.getContext('2d').drawImage(image,0,0,W,H);
  const normalized=canvas.toDataURL('image/png');
  // Keep the decoded bitmap ready for immediate submission and redraw.
  _imageCache.set(normalized,canvas);
  return normalized;
}

function resolveDrawableImage(dataUrl, onLoad){
  if(_imageCache.has(dataUrl))return _imageCache.get(dataUrl);
  if(_imageLoader){
    const img=_imageLoader(dataUrl);
    if(img){_imageCache.set(dataUrl,img);return img;}
  }
  if(typeof Image==='function'){
    const img=new Image();
    img.onload=()=>{_imageCache.set(dataUrl,img);if(onLoad)onLoad();};
    img.src=dataUrl;
    if(img.complete&&img.naturalWidth>0){_imageCache.set(dataUrl,img);return img;}
  }
  return null;
}

export function drawShape(ctx, s, onAsyncLoad=null, imageLoader=null) {
  if(!s)return;
  if(s.type==='fill'){
    floodFillCanvas(ctx,s.x,s.y,s.fill||s.color||'#202633',s.tolerance??36);
    return;
  }
  ctx.save();
  if(s.transform){
    const b=shapeBounds({...s,transform:undefined});
    const cx=s.transform.cx??(b.x+b.w/2);
    const cy=s.transform.cy??(b.y+b.h/2);
    ctx.translate((s.transform.tx||0)+cx,(s.transform.ty||0)+cy);
    if(s.transform.rotate)ctx.rotate(s.transform.rotate*Math.PI/180);
    if(s.transform.sx!==undefined||s.transform.sy!==undefined)ctx.scale(s.transform.sx??1,s.transform.sy??1);
    ctx.translate(-cx,-cy);
  }
  if(s.type==='image'){
    const img=imageLoader?imageLoader(s.dataUrl):resolveDrawableImage(s.dataUrl,onAsyncLoad);
    if(img)ctx.drawImage(img,s.x??0,s.y??0,s.w??W,s.h??H);
    ctx.restore();
    return;
  }
  const brush=s.brush||'pen';
  const defaultAlpha=brush==='marker'?0.42:brush==='pencil'?0.82:brush==='spray'?0.72:1;
  ctx.globalAlpha=s.opacity??defaultAlpha;
  ctx.strokeStyle=brush==='eraser'?'#ffffff':(s.color||'#202633');
  ctx.fillStyle=s.fill||'transparent';
  ctx.lineWidth=brush==='marker'?Math.max(8,(s.width||5)*1.7):brush==='pencil'?Math.max(1,(s.width||5)*0.65):(s.width||5);
  ctx.lineCap=brush==='marker'?'square':'round';
  ctx.lineJoin='round';
  if(brush==='spray'&&s.type==='line'){
    drawSpray(ctx,s);
    ctx.restore();
    return;
  }
  ctx.beginPath();
  if (s.type === 'ellipse') ctx.ellipse(s.x,s.y,s.rx,s.ry,0,0,Math.PI*2);
  else if (s.type === 'rect') ctx.rect(s.x,s.y,s.w,s.h);
  else if (s.type === 'curve' && Array.isArray(s.points) && s.points.length >= 3) {
    ctx.moveTo(s.points[0][0],s.points[0][1]);
    if(s.points.length===3)ctx.quadraticCurveTo(s.points[1][0],s.points[1][1],s.points[2][0],s.points[2][1]);
    else ctx.bezierCurveTo(s.points[1][0],s.points[1][1],s.points[2][0],s.points[2][1],s.points[3][0],s.points[3][1]);
  }
  else { (s.points||[]).forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y)); if(s.type==='polygon')ctx.closePath(); }
  if (s.fill && s.fill !== 'none')ctx.fill();
  if (s.color !== 'none') ctx.stroke();
  ctx.restore();
}

export function paint(canvas, shapes, {panX=0,panY=0,selectedIndices=[],imageLoader=null}={}) {
  const c=canvas.getContext('2d');
  c.fillStyle='#fff';
  c.fillRect(0,0,canvas.width,canvas.height);
  c.save();
  c.scale(canvas.width/W,canvas.height/H);
  if(panX||panY)c.translate(panX,panY);
  const rerun=()=>paint(canvas,shapes,{panX,panY,selectedIndices,imageLoader});
  shapes.forEach(s=>drawShape(c,s,rerun,imageLoader));
  if(selectedIndices.length){
    c.save();
    c.strokeStyle='#2563eb';
    c.lineWidth=2;
    c.setLineDash([6,4]);
    for(const idx of selectedIndices){
      const b=shapeBounds(shapes[idx]);
      c.strokeRect(b.x-4,b.y-4,b.w+8,b.h+8);
    }
    c.restore();
  }
  c.restore();
}

export function png(shapes) {
  const c=document.createElement('canvas');
  c.width=W;c.height=H;
  paint(c,shapes);
  return c.toDataURL('image/png');
}
