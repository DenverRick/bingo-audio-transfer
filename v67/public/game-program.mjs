import {getGoal,goalId} from './game-goals.mjs';
export const PROGRAM_LENGTH=10;
const PRIZES_40_PLAYERS=[50,50,50,60,60,60,70,70,70,150];
export function superBingoPrize(round){
 return Number.isInteger(round)?PRIZES_40_PLAYERS[round-1]??null:null;
}
export const SUGGESTED_PROGRAM=['standard','sixpack','x','c','crown','checkerboard','layercake','largeframe','tictacdough','blackout'].map(goal=>({goal,mode:'clear'}));
export function programRounds(value){
 if(!Array.isArray(value)||value.length!==PROGRAM_LENGTH)return null;
 const rounds=[];
 for(let i=0;i<value.length;i++){
  const row=value[i];if(!row||!getGoal(row.goal)||!['clear','keep'].includes(row.mode))return null;
  // Older saved plans may contain same-card Blackout. Preserve their patterns,
  // but all future rounds now begin with a fresh board.
  rounds.push({goal:goalId(row.goal),mode:'clear'});
 }
 return rounds;
}
export function activeProgram(value){
 const rounds=programRounds(value?.rounds);
 return rounds&&typeof value.id==='string'&&value.id.length>0&&value.id.length<=80&&Number.isInteger(value.index)&&value.index>=-1&&value.index<PROGRAM_LENGTH?{id:value.id,index:value.index,rounds}:null;
}
export function nextProgramRound(game){
 const program=activeProgram(game.program);if(!program)return null;
 const index=game.introId&&!game.prepared?program.index:program.index+1;
 return index>=0&&index<PROGRAM_LENGTH?{...program.rounds[index],index,number:index+1}:null;
}

