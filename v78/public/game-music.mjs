// Game music (Rick N's music beds, December 2): background music under the caller.
// The walk-in song plays from the marquee panel (marquee-music.mjs); this module plays
// everything after the welcome. Each track streams from an <audio> element and loops,
// so a bed that runs out starts again. The music drops whenever someone speaks.
const BASE='/audio/music-v1/';
// trim evens out loudness between tracks (measured RMS, aimed at about -18 dBFS).
// restart: true starts the track from the top each time it comes in;
// false (the game beds) carries on where it left off within the same game.
export const MUSIC_TRACKS={
 bed1:{file:'bed1.m4a',trim:.87,restart:false},
 bed2:{file:'bed2.m4a',trim:.65,restart:false},
 bed3:{file:'bed3.m4a',trim:.79,restart:false},
 checking:{file:'bed4-checking.m4a',trim:.86,restart:true},
 winner:{file:'bed5-winner.m4a',trim:1,restart:true},
 ending:{file:'ending-walkout.m4a',trim:.88,restart:true}
};
export const DUCKED=.35;          // share of the music level kept while someone speaks
export const DEFAULT_LEVEL=30;    // percent
export const MAX_LEVEL=100;
// Games 1, 4, 7 → Bed 1; Games 2, 5, 8, 10 → Bed 2; Games 3, 6, 9 → Bed 3.
export function bedForGame(n){
 if(!Number.isInteger(n)||n<1)return null;
 if(n===10)return 'bed2';
 return 'bed'+((n-1)%3+1);
}
// Which track belongs to the moment. Returns {track,key} or null for silence.
// key changes when a game bed should start again from the top (a new game).
export function musicCue(s){
 if(s.projection||s.practice||s.marquee||s.video)return null;
 if(s.announced)return s.finale?{track:'ending',key:'end'}:{track:'winner',key:'win:'+s.number};
 if(s.checking)return {track:'checking',key:'check:'+s.number};
 if(s.inGame){const bed=bedForGame(s.number);return bed?{track:bed,key:'game:'+s.number}:null;}
 return null;
}

export class GameMusic{
 constructor({cue,speaking,createAudio=src=>new Audio(src),onChange=()=>{}}){
  Object.assign(this,{cue,speaking,createAudio,onChange});
  this.enabled=false;this.level=DEFAULT_LEVEL/100;this.players=new Map();this.current=null;this.keys=new Map();
  this.quietSince=0;this.error=false;this.timer=null;
 }
 player(track){
  let p=this.players.get(track);
  if(!p){
   const audio=this.createAudio(BASE+MUSIC_TRACKS[track].file);
   audio.loop=true;audio.preload='auto';audio.volume=0;
   p={track,audio,volume:0};this.players.set(track,p);
  }
  return p;
 }
 setEnabled(on){
  this.enabled=!!on;this.error=false;
  if(this.enabled&&!this.timer)this.timer=setInterval(()=>this.update(),100);
  if(!this.enabled){this.current=null;}
  this.update();this.onChange();
 }
 setLevel(percent){this.level=Math.max(0,Math.min(MAX_LEVEL,Number(percent)||0))/100;this.update();}
 // Target volume for the playing track: drops at once when speech starts and
 // comes back up gently after a short silence, so it does not bounce between calls.
 target(track,now){
  if(this.speaking())this.quietSince=0;else if(!this.quietSince)this.quietSince=now;
  const quiet=this.quietSince&&now-this.quietSince>1200;
  return Math.min(1,this.level*MUSIC_TRACKS[track].trim*(quiet?1:DUCKED));
 }
 update(now=Date.now()){
  const cue=this.enabled?this.cue():null;
  if(cue&&cue.track!==this.current){
   const p=this.player(cue.track),fresh=MUSIC_TRACKS[cue.track].restart||this.keys.get(cue.track)!==cue.key;
   if(fresh){try{p.audio.currentTime=0;}catch{}}
   this.keys.set(cue.track,cue.key);this.current=cue.track;
   p.audio.play().then(()=>{if(this.error){this.error=false;this.onChange();}}).catch(()=>{if(this.current===cue.track){this.error=true;this.onChange();}});
  }else if(cue&&this.keys.get(cue.track)!==cue.key){
   // Still playing, but a new game began on the same track: start it from the top.
   this.keys.set(cue.track,cue.key);const p=this.player(cue.track);try{p.audio.currentTime=0;}catch{}
  }
  if(!cue)this.current=null;
  // Fade every player toward its target: the current track up, the others out.
  for(const p of this.players.values()){
   const goal=p.track===this.current?this.target(p.track,now):0;
   const step=goal<p.volume?(p.track===this.current?.08:.03):.02; // duck fast, swell and fade out slowly
   p.volume=goal>p.volume?Math.min(goal,p.volume+step):Math.max(goal,p.volume-step);
   try{p.audio.volume=p.volume;}catch{}
   if(p.volume===0&&p.track!==this.current&&!p.audio.paused)p.audio.pause();
  }
  if(!this.enabled&&this.timer&&[...this.players.values()].every(p=>p.volume===0)){clearInterval(this.timer);this.timer=null;}
 }
 get playing(){return !!this.current;}
 stopNow(){this.enabled=false;this.current=null;for(const p of this.players.values()){p.volume=0;try{p.audio.volume=0;p.audio.pause();}catch{}}if(this.timer){clearInterval(this.timer);this.timer=null;}}
}
