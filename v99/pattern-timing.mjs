// Predicted calling minutes per pattern, from a simulation of 60 cards in play (Dec 2026).
// [Game 1 pace: 10 s between calls, each number said twice;
//  Games 2-5: 6 s, said twice; Games 6-10: 6 s, said once]. Overhead covers the welcome,
// rules, presenter moments, winner checks and breaks between games.
export const PATTERN_MINUTES={
  "corners":[3.0,2.2,1.6],
  "postage":[4.3,3.1,2.3],
  "smalldiamond":[4.4,3.2,2.4],
  "standard":[4.8,3.5,2.7],
  "diagonal":[4.9,3.6,2.7],
  "sixpack":[5.7,4.2,3.1],
  "horizontal":[6.1,4.5,3.4],
  "vertical":[6.3,4.6,3.4],
  "candlestick":[6.6,4.8,3.6],
  "smallkite":[6.8,5.0,3.8],
  "smallframe":[7.6,5.6,4.2],
  "doublepostage":[8.3,6.1,4.6],
  "x":[10.1,7.4,5.6],
  "superhighway":[10.3,7.6,5.7],
  "arrow":[10.5,7.7,5.8],
  "checkmark":[10.5,7.7,5.8],
  "number4":[11.3,8.3,6.2],
  "checkmark7":[11.7,8.5,6.4],
  "h":[12.1,8.8,6.6],
  "m":[12.2,8.8,6.6],
  "w":[12.2,8.8,6.6],
  "plus":[12.6,9.2,6.9],
  "largediamond":[12.5,9.2,7.0],
  "number7":[12.6,9.2,7.0],
  "t":[12.6,9.2,7.0],
  "l":[13.5,9.8,7.4],
  "pyramid":[13.4,9.8,7.4],
  "checkerboard":[15.0,11.0,8.3],
  "crown":[15.0,11.0,8.3],
  "z":[15.0,11.0,8.3],
  "c":[15.4,11.2,8.5],
  "u":[15.5,11.3,8.5],
  "layercake":[15.8,11.6,8.7],
  "tictacdough":[16.4,11.9,9.0],
  "largeframe":[16.5,12.0,9.0],
  "e":[16.5,12.0,9.0],
  "blackout":[17.9,13.0,9.8]
};
export const OVERHEAD_MINUTES=23;
export const TARGET_MINUTES=90;
// Minutes for one game: which pace band applies depends on where the game sits in the evening.
export function gameMinutes(goal,gameNumber){
  const m=PATTERN_MINUTES[goal];if(!m)return null;
  return gameNumber===1?m[0]:gameNumber<=5?m[1]:m[2];
}
// Calling minutes for a lineup (array of pattern ids, Game 1 first) and the whole evening.
export function eveningMinutes(goals){
  const games=goals.map((g,i)=>gameMinutes(g,i+1));
  const known=games.filter(m=>m!==null);
  const calling=known.reduce((a,b)=>a+b,0);
  return {games,calling,total:calling+OVERHEAD_MINUTES,complete:known.length===goals.length};
}
