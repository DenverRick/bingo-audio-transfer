import {winningPatterns} from './card-rules.mjs';
export const GOALS = [
  {id:'standard',name:'Standard — any straight line',rule:'Complete one horizontal, vertical, or diagonal line.',example:'Example — any straight line counts.',cells:[0,6,12,18,24]},
  {id:'horizontal',name:'One horizontal line',rule:'Complete any one row across.',example:'Example — any row counts.',cells:[10,11,12,13,14]},
  {id:'vertical',name:'One vertical line',rule:'Complete any one column down.',example:'Example — any column counts.',cells:[2,7,12,17,22]},
  {id:'diagonal',name:'One diagonal line',rule:'Complete either corner-to-corner diagonal.',example:'Example — either diagonal counts.',cells:[0,6,12,18,24]},
  {id:'corners',name:'Four corners',rule:'Mark all four corner squares.',example:'All four corners.',cells:[0,4,20,24]},
  {id:'x',name:'Letter X',rule:'Complete both diagonals.',example:'Both diagonals together.',cells:[0,4,6,8,12,16,18,20,24]},
  {id:'sixpack',name:'Six Pack',rule:'Complete a solid 2×3 or 3×2 block anywhere on the card.',example:'Either orientation counts.',cells:[0,1,5,6,10,11]},
  {id:'c',name:'Letter C',rule:'Complete the top row, left column, and bottom row.',example:'The fixed Letter C as shown.',cells:winningPatterns('c')[0]},
  {id:'crown',name:'Crown',rule:'Complete the top square of the B, N and O columns, plus all of rows 2 and 3.',example:'Three points on top of two full rows.',cells:winningPatterns('crown')[0]},
  {id:'checkerboard',name:'Checkerboard',rule:'Mark every other square, starting at the top left.',example:'The free center is part of the pattern.',cells:winningPatterns('checkerboard')[0]},
  {id:'layercake',name:'Layer Cake',rule:'Complete rows 1, 3, and 5.',example:'Three full rows.',cells:winningPatterns('layercake')[0]},
  {id:'tictacdough',name:'Tic Tac Dough',rule:'Complete the I and G columns and rows 2 and 4.',example:'A full tic-tac-toe grid.',cells:winningPatterns('tictacdough')[0]},
  {id:'postage',name:'Postage stamp — any corner',rule:'Complete a 2×2 block in any one corner.',example:'Any one of the four corners counts.',cells:[0,1,5,6]},
  {id:'plus',name:'Plus sign',rule:'Complete the middle row and middle column.',example:'Both lines together; the center is free.',cells:[2,7,10,11,12,13,14,17,22]},
  {id:'l',name:'Letter L',rule:'Complete the left column and bottom row, exactly as shown.',example:'Fixed L — no rotations.',cells:[0,5,10,15,20,21,22,23,24]},
  {id:'t',name:'Letter T',rule:'Complete the top row and middle column, exactly as shown.',example:'Fixed T — no rotations.',cells:[0,1,2,3,4,7,12,17,22]},
  {id:'smallframe',name:'Small picture frame',rule:'Complete the eight squares surrounding the free center.',example:'The inner ring of eight squares.',cells:[6,7,8,11,13,16,17,18]},
  {id:'largeframe',name:'Large picture frame',rule:'Complete all 16 squares around the outside edge.',example:'The entire outer edge.',cells:[0,1,2,3,4,5,9,10,14,15,19,20,21,22,23,24]},
  {id:'blackout',name:'Blackout — full card',rule:'Mark all 24 numbers plus the free center.',example:'Every square, including the free center.',cells:Array.from({length:25},(_,i)=>i)}
];
// Ladder was removed on Nov 29 and replaced by Crown; saved games and plans that still say Ladder become Crown.
export const goalId=id=>id==='ladder'?'crown':id;
export const getGoal=id=>GOALS.find(g=>g.id===goalId(id))||null;

// Call history drives the example, so both windows and restored games agree.
// The complete set remains eligible for verification, regardless of this example.
export function goalExample(id,callCount=0){
 const patterns=winningPatterns(id);
 const count=Number.isInteger(callCount)&&callCount>=0?callCount:0;
 // Alternate orientations before moving to another position. Verification still
 // uses every valid pattern, not just the example currently on screen.
 const index=id==='standard'?count%3===0?Math.floor(count/3)%5:count%3===1?5+Math.floor(count/3)%5:10+Math.floor(count/3)%2
  :id==='sixpack'?(count%2)*12+Math.floor(count/2)%12
  :patterns.length?count%patterns.length:0;
 return {cells:patterns[index]||[],index,total:patterns.length};
}

export function goalPreview(id){
 const patterns=winningPatterns(id);
 if(id==='standard')return [
  {label:'Horizontal',cells:patterns[2]},
  {label:'Vertical',cells:patterns[7]},
  {label:'Diagonal',cells:patterns[10]}
 ];
 if(id==='sixpack')return [
  {label:'2 wide × 3 tall',cells:patterns[0]},
  {label:'3 wide × 2 tall',cells:patterns[12]}
 ];
 return patterns.slice(0,3).map((cells,index)=>({
  label:patterns.length>1?'Example '+(index+1):'',cells
 }));
}

// A locally generated ball-rattle loop. No network or speech API use.
export class CageSound {
  constructor(onError){this.context=null;this.source=null;this.buffer=null;this.onError=onError;}
  unlock(){
    try{
      this.context??=new (window.AudioContext||window.webkitAudioContext)();
      this.context.resume().catch(()=>this.onError());
    }catch{this.onError();}
  }
  start(){
    if(this.source)return;
    const ctx=this.context;if(!ctx||ctx.state!=='running')return;
    try{
      if(!this.buffer){
        this.buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
        const data=this.buffer.getChannelData(0);
        for(let hit=0;hit<22;hit++){
          const offset=Math.floor((hit/11+Math.random()*.025)*ctx.sampleRate);
          for(let i=0;i<ctx.sampleRate*.045&&offset+i<data.length;i++){
            const t=i/ctx.sampleRate;
            data[offset+i]+=2*((Math.random()-.5)*Math.exp(-t*100)*.18+Math.sin(t*1900)*Math.exp(-t*170)*.035); // +6 dB for room audio.
          }
        }
      }
      this.source=ctx.createBufferSource();this.source.buffer=this.buffer;this.source.loop=true;
      this.source.connect(ctx.destination);this.source.start();
    }catch{this.stop();this.onError();}
  }
  stop(){if(this.source){try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}}
}

