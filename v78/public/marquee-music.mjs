// Walk-in music: the Geeks Super Bingo song (Rick N, December 1).
export const MARQUEE_TRACK='/audio/music-v1/walkin.m4a';
export async function loadPianoBuffer(context){
 const response=await fetch(MARQUEE_TRACK,{credentials:'same-origin',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error('Music unavailable');
 return context.decodeAudioData(await response.arrayBuffer());
}

export class MarqueeMusic{
 constructor({panel,button,volume,label,status,createContext=()=>new AudioContext(),loadBuffer=loadPianoBuffer}){
  Object.assign(this,{panel,button,volume,label,status,createContext,loadBuffer});
  this.available=false;this.playing=false;this.starting=false;this.attempt=0;this.level=.15;this.fade=Promise.resolve();
  button.onclick=()=>this.playing||this.starting?this.stop():this.start();
  volume.oninput=()=>{
   this.level=Math.max(0,Math.min(.4,Number(volume.value)/100||0));label.textContent=Math.round(this.level*100)+'%';
   if(this.playing){const now=this.context.currentTime;this.gain.gain.cancelScheduledValues(now);this.gain.gain.setTargetAtTime(this.level,now,.08);}
  };
  this.render();
 }
 render(){
  this.panel.hidden=!this.available;
  this.button.textContent=this.starting?'Cancel music start':this.playing?'Stop background music':'Play background music';
  this.button.setAttribute('aria-pressed',String(this.playing));
  this.status.textContent=this.error?'Music could not play. Try again; the game can continue.':this.starting?'Preparing quiet music…':this.playing?'Playing the Geeks Super Bingo song · fades out before the welcome':'Off · Geeks Super Bingo walk-in song';
 }
 setAvailable(value){this.available=value;if(!value&&(this.playing||this.starting))this.stop();this.render();}
 async start(){
  if(!this.available||this.playing||this.starting)return;
  const attempt=++this.attempt;this.starting=true;this.error=false;this.render();
  try{
   this.context??=this.createContext();await this.context.resume();await this.fade;
   if(attempt!==this.attempt||!this.available)return;
   if(this.context.state!=='running')throw new Error('Audio unavailable');
   this.buffer??=await this.loadBuffer(this.context);
   if(attempt!==this.attempt||!this.available)return;
   if(this.context.state!=='running')throw new Error('Audio unavailable');
   const source=this.context.createBufferSource(),gain=this.context.createGain();
   source.buffer=this.buffer;source.loop=true;source.connect(gain);gain.connect(this.context.destination);
   gain.gain.setValueAtTime(0,this.context.currentTime);gain.gain.linearRampToValueAtTime(this.level,this.context.currentTime+1.5);
   source.start();this.source=source;this.gain=gain;this.starting=false;this.playing=true;this.render();
  }catch{
   if(attempt!==this.attempt)return;
   this.starting=false;this.playing=false;this.error=true;this.render();
  }
 }
 stop(seconds=.8){
  this.attempt++;this.starting=false;this.playing=false;this.error=false;
  const source=this.source,gain=this.gain;this.source=null;this.gain=null;
  if(source){
   const now=this.context.currentTime;
   gain.gain.cancelScheduledValues(now);gain.gain.setValueAtTime(gain.gain.value,now);gain.gain.linearRampToValueAtTime(0,now+seconds);
   source.stop(now+seconds);
   this.fade=new Promise(resolve=>setTimeout(()=>{source.disconnect();gain.disconnect();resolve();},seconds*1000+30));
  }
  this.render();return this.fade;
 }
 quiet(){return this.stop();}
}