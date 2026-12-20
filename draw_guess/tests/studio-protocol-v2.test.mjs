import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createCanvas} from '@napi-rs/canvas';
import {Game} from '../lib/game.mjs';
import {applyDrawingEdit,applyDrawingOps,DRAWING_PROTOCOL_VERSION,DrawingFormatError,validateShapes} from '../lib/shapes.mjs';
import {previewDrawingEdit,requestDrawing} from '../lib/drawing-response.mjs';
import {renderRelayDrawing} from '../lib/relay-renderer.mjs';
import {DrawingHistory,shapeBounds,transformShape} from '../public/drawing.mjs';
import {partialStroke,shapePath,strokeDuration} from '../public/drawing-playback.mjs';

test('full-resolution noisy Paint image stays editable and can be submitted to the guesser',async()=>{
  const canvas=createCanvas(1000,650),ctx=canvas.getContext('2d');
  const bitmap=ctx.createImageData(1000,650);
  bitmap.data.set(randomBytes(bitmap.data.length));
  for(let i=3;i<bitmap.data.length;i+=4)bitmap.data[i]=255;
  ctx.putImageData(bitmap,0,0);
  const image=canvas.toDataURL('image/png');
  assert.ok(image.length>2_500_000);
  const shapes=validateShapes([{type:'image',dataUrl:image,x:0,y:0,w:1000,h:650}]);
  assert.deepEqual(shapeBounds(shapes[0]),{x:0,y:0,w:1000,h:650});
  const rendered=await renderRelayDrawing(shapes);
  assert.ok(rendered.length>2_500_000);
  assert.ok(await renderRelayDrawing([transformShape(shapes[0],{tx:50})])!==rendered);
  const game=new Game({players:[{id:'ai',name:'AI'}],mode:'duel',category:'食物',
    words:[{answer:'西瓜',category:'食物'},{answer:'苹果',category:'食物'}],
    run:async()=>({guess:'香蕉',reason:'测试'}),banter:false,revealDelay:0});
  try{
    await game.next();
    await game.beginGuess({image,shapes});
    assert.equal(game.phase,'review');
    assert.equal(game.image,image);
  }finally{game.finish();}
});

test('v2 协议支持铅笔/马克笔/喷枪/橡皮、曲线、填充与变换并可服务端渲染为真实 PNG',async()=>{
  const shapes=validateShapes([
    {type:'rect',x:80,y:80,w:320,h:240,color:'#202633',width:6},
    {type:'fill',x:140,y:140,fill:'#f3ca24'},
    {type:'curve',points:[[100,400],[300,250],[500,400]],color:'#2983c7',width:8,brush:'marker'},
    {type:'line',points:[[520,120],[620,180],[700,140]],color:'#db2450',width:10,brush:'spray'},
    {type:'line',points:[[200,500],[400,520]],color:'#202633',width:4,brush:'pencil'},
    {type:'ellipse',x:780,y:320,rx:60,ry:45,color:'#30a357',fill:'#30a357',width:4,transform:{tx:15,ty:-10,sx:1.2,sy:1.2,rotate:20}},
  ]);
  assert.equal(shapes.length,6);
  assert.equal(shapes[1].type,'fill');
  assert.equal(shapes[2].brush,'marker');
  assert.equal(shapes[3].brush,'spray');
  const pngUrl=await renderRelayDrawing(shapes);
  assert.ok(pngUrl.startsWith('data:image/png;base64,'));
  assert.ok(pngUrl.length>1500);
});

test('v2 版本化局部修改 ops 支持 replace、remove、transform、append 并校验非法操作',()=>{
  const base=validateShapes([
    {type:'rect',x:100,y:100,w:120,h:120,color:'#202633',width:5},
    {type:'ellipse',x:400,y:300,rx:50,ry:50,color:'#db2450',width:5},
  ]);
  const updated=applyDrawingEdit({
    protocolVersion:DRAWING_PROTOCOL_VERSION,
    ops:[
      {op:'replace',index:0,shape:{type:'rect',x:120,y:120,w:140,h:140,color:'#2983c7',fill:'#f3ca24',width:6}},
      {op:'transform',indices:[1],tx:40,ty:-20,sx:1.25,sy:1.25,rotate:30},
      {op:'add',shape:{type:'curve',points:[[50,50],[120,20],[200,50]],color:'#30a357',width:4}},
    ],
  },base);
  assert.equal(updated.length,3);
  assert.equal(updated[0].fill,'#f3ca24');
  assert.equal(updated[1].transform.tx,40);
  assert.equal(updated[1].transform.rotate,30);
  assert.equal(updated[2].type,'curve');

  const removed=applyDrawingOps([{op:'remove',index:0}],updated);
  assert.equal(removed.length,2);

  assert.throws(()=>applyDrawingEdit({protocolVersion:99,ops:[]},base),DrawingFormatError);
  assert.throws(()=>applyDrawingOps([{op:'replace',index:99,shape:base[0]}],base),DrawingFormatError);
  assert.throws(()=>applyDrawingOps([{op:'clear'}],base),/空白画面/);
});

test('AI 绘画渲染反馈可读取当前 PNG 并提交校验后的 v2 增量修改',async()=>{
  const previous=validateShapes([{type:'ellipse',x:500,y:320,rx:120,ry:100,color:'#202633',width:6}]);
  let receivedImage=null;
  const result=await requestDrawing({
    player:{id:'ai-1',name:'测试AI'},
    word:{answer:'太阳',category:'自然'},
    previous,
    includeFeedbackImage:true,
    run:async(_player,_prompt,image)=>{
      receivedImage=image;
      return {
        protocolVersion:2,
        ops:[
          {op:'add',shape:{type:'fill',x:500,y:320,fill:'#f3ca24'}},
          {op:'add',shape:{type:'line',points:[[500,180],[500,120]],color:'#f09524',width:8}},
        ],
        hint:'发出光芒',
        hints:{},
      };
    },
  });
  assert.ok(receivedImage&&receivedImage.startsWith('data:image/png;base64,'));
  assert.equal(result.shapes.length,3);
  assert.equal(result.shapes[1].type,'fill');

  const preview=await previewDrawingEdit({
    protocolVersion:2,
    ops:[{op:'transform',indices:[0],tx:10,ty:10}],
  },result.shapes);
  assert.equal(preview.protocolVersion,2);
  assert.equal(preview.shapeCount,3);
  assert.ok(preview.image.startsWith('data:image/png;base64,'));
});

test('DrawingHistory 支持完整撤销与重做，且新图形与旧笔画均兼容分步回放',async()=>{
  const history=new DrawingHistory();
  let shapes=[{type:'line',points:[[10,10],[50,50]],color:'#202633',width:5}];
  history.push(shapes);
  shapes=[...shapes,transformShape({type:'rect',x:100,y:100,w:60,h:40,color:'#db2450',width:4},{tx:20,ty:10,rotate:15})];
  assert.ok(history.canUndo());
  assert.equal(history.canRedo(),false);
  const b=shapeBounds(shapes[1]);
  assert.equal(b.x,120);
  shapes=history.undo(shapes);
  assert.equal(shapes.length,1);
  assert.ok(history.canRedo());
  shapes=history.redo(shapes);
  assert.equal(shapes.length,2);

  const curve={type:'curve',points:[[0,0],[100,200],[200,0]],color:'#2983c7',width:5,brush:'marker'};
  assert.ok(shapePath(curve).length>10);
  assert.ok(strokeDuration(curve,'normal')>0);
  const mid=partialStroke(curve,0.5);
  assert.equal(mid.brush,'marker');
  const fill={type:'fill',x:200,y:200,fill:'#30a357'};
  assert.deepEqual(partialStroke(fill,0.5),fill);

  // External Paint / pasted raster image shape validates, renders, and plays back.
  const samplePng=await renderRelayDrawing([{type:'ellipse',x:100,y:100,rx:40,ry:40,color:'#db2450',fill:'#f3ca24',width:4}]);
  const imgShapes=validateShapes([{type:'image',dataUrl:samplePng,x:0,y:0,w:1000,h:650}]);
  assert.equal(imgShapes[0].type,'image');
  assert.deepEqual(partialStroke(imgShapes[0],0.5),imgShapes[0]);
  const rendered=await renderRelayDrawing(imgShapes);
  assert.ok(rendered.startsWith('data:image/png;base64,'));
});
