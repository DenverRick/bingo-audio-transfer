// Positions are row-major: B I N G O, top row first; index 12 is free.
export function cardNumber(value){
 const text=String(value??'').trim();
 return /^\d{1,6}$/.test(text)&&Number(text)>0?String(Number(text)):null;
}
export function cardErrors(cells){
 if(!Array.isArray(cells)||cells.length!==25)return ['A card needs all 25 square positions.'];
 const errors=[],seen=new Set();
 cells.forEach((n,i)=>{
  if(i===12){if(n!==null)errors.push('The center square must be free.');return;}
  const col=i%5,min=col*15+1,max=min+14;
  if(!Number.isInteger(n)||n<min||n>max)errors.push('Row '+(Math.floor(i/5)+1)+', '+'BINGO'[col]+': enter '+min+'–'+max+'.');
  else if(seen.has(n))errors.push('Number '+n+' appears twice.');else seen.add(n);
 });
 return errors;
}
export function winningPatterns(goal){
 const rows=Array.from({length:5},(_,r)=>Array.from({length:5},(_,c)=>r*5+c));
 const cols=Array.from({length:5},(_,c)=>Array.from({length:5},(_,r)=>r*5+c));
 const diagonals=[[0,6,12,18,24],[4,8,12,16,20]];
 if(goal==='standard')return [...rows,...cols,...diagonals];
 if(goal==='horizontal')return rows;
 if(goal==='vertical')return cols;
 if(goal==='diagonal')return diagonals;
 if(goal==='corners')return [[0,4,20,24]];
 if(goal==='postage')return [0,3,15,18].map(start=>[start,start+1,start+5,start+6]);
 if(goal==='plus')return [[2,7,10,11,12,13,14,17,22]];
 if(goal==='l')return [[0,5,10,15,20,21,22,23,24]];
 if(goal==='t')return [[0,1,2,3,4,7,12,17,22]];
 if(goal==='smallframe')return [[6,7,8,11,13,16,17,18]];
 if(goal==='largeframe')return [[0,1,2,3,4,5,9,10,14,15,19,20,21,22,23,24]];
 if(goal==='x')return [[0,4,6,8,12,16,18,20,24]];
 if(goal==='c')return [[...rows[0],5,10,15,...rows[4]]];
 // Crown (Rick N, Nov 29; replaced Ladder): the top square of the B, N and O columns, plus all of rows 2 and 3.
 if(goal==='crown')return [[0,2,4,...rows[1],...rows[2]]];
 if(goal==='checkerboard')return [Array.from({length:13},(_,i)=>i*2)];
 if(goal==='layercake')return [[...rows[0],...rows[2],...rows[4]]];
 if(goal==='tictacdough')return [[...cols[1],...cols[3],5,7,9,15,17,19]];
 if(goal==='blackout')return [Array.from({length:25},(_,i)=>i)];
 if(goal==='sixpack')return [[2,3],[3,2]].flatMap(([width,height])=>
  Array.from({length:(6-width)*(6-height)},(_,i)=>{
   const start=Math.floor(i/(6-width))*5+i%(6-width);
   return Array.from({length:6},(_,j)=>start+Math.floor(j/width)*5+j%width);
  })
 );
 return [];
}
export function checkCard(cells,called,goal){
 const errors=cardErrors(cells),patterns=winningPatterns(goal);
 if(errors.length||!patterns.length)return {valid:false,errors:errors.length?errors:['Choose a game format first.'],winning:[],pattern:[],missing:[]};
 const calledSet=new Set(called),missing=p=>p.filter(i=>i!==12&&!calledSet.has(cells[i]));
 const winning=patterns.find(p=>missing(p).length===0);
 const closest=winning||patterns.reduce((a,b)=>missing(a).length<=missing(b).length?a:b);
 return {valid:!!winning,errors:[],winning:winning||[],pattern:closest,missing:missing(closest).map(i=>cells[i])};
}
