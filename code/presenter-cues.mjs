export const CREDITS_DURATION_MS=28000;
export const PRESENTER_CUES={
 // The snack and halfway videos were cut (Rick N, November 28): they break the momentum.
 // The Game 4, 7 and 10 presenter moments are voice only for now (recorded-voice.mjs VOICE_CUES).
 closing:{title:'Thank you for playing Geeks Super Bingo',clips:[['thanks-laura','Laura'],['cleanup-laura','Laura'],['feedback-chris','Chris'],['goodnight-chris','Chris']]}
};
export class PresenterCues{
 constructor({projection=false,onChange=()=>{}}={}){
  Object.assign(this,{projection,onChange,state:null,resolve:null,timer:null,creditsTimer:null,creditsKey:null,attempt:0});
  this.panel=document.getElementById('presenterCue');this.status=document.getElementById('presenterCueStatus');this.skip=document.getElementById('skipPresenterCue');this.videos=new Map();
  this.credits=document.getElementById('closingCredits');this.creditRoll=document.getElementById('closingCreditsRoll');
  for(const {clips} of Object.values(PRESENTER_CUES))for(const [id,host] of clips){
   const video=document.createElement('video');video.src='/video/bingo-cues/'+id+'.mp4';video.preload='auto';video.playsInline=true;video.muted=projection;video.hidden=true;video.setAttribute('aria-label',host+' speaking');
   const track=document.createElement('track');track.kind='captions';track.src='/video/bingo-cues/'+id+'.vtt';track.srclang='en';track.label='English';track.default=true;video.append(track);
   video.onended=()=>{if(this.projection){video.hidden=true;return;}if(this.clipId()!==id)return;if(this.state.index+1<PRESENTER_CUES[this.state.cue].clips.length)this.part(this.state.index+1);else if(this.state.cue==='closing')this.startCredits();else this.finish(true);};
   video.onerror=()=>{if(!projection&&this.clipId()===id)this.problem();};
   video.onwaiting=()=>{if(!projection&&this.clipId()===id)this.arm();};
   video.onplaying=()=>{if(!projection&&this.clipId()===id){clearTimeout(this.timer);this.state.error=false;this.render();this.onChange();}};
   this.videos.set(id,video);document.getElementById('presenterCueVideos').append(video);
  }
  this.skip.onclick=()=>this.finish(true);
 }
 get active(){return !!this.state;}
 clipId(){return this.state?PRESENTER_CUES[this.state.cue]?.clips[this.state.index]?.[0]:null;}
 snapshot(){const video=this.videos.get(this.clipId());return this.state?{...this.state,time:video.currentTime,playing:!video.paused}:null;}
 render(){
  const state=this.state;this.panel.hidden=!state;this.credits.hidden=!state?.creditsAt;document.body.classList.toggle('presenter-active',!!state);if(!state)return;
  this.skip.hidden=this.projection;this.skip.textContent=state.creditsAt?'End credits':'Skip presenter · continue';
  if(state.creditsAt){
   document.getElementById('presenterCueTitle').textContent='Geeks Super Bingo';this.status.textContent='Closing credits';
   for(const video of this.videos.values())video.hidden=true;
   if(this.creditsKey!==state.id){this.creditsKey=state.id;this.creditRoll.style.animationDuration=CREDITS_DURATION_MS+'ms';this.creditRoll.style.animationDelay=-Math.max(0,Date.now()-state.creditsAt)+'ms';}
   return;
  }
  const cue=PRESENTER_CUES[state.cue],host=cue.clips[state.index][1];document.getElementById('presenterCueTitle').textContent=cue.title;
  this.status.textContent=state.error?'The presenter could not play. Skip this appearance to keep the session moving.':host+' is on the public display.';
  for(const [id,video] of this.videos)video.hidden=id!==this.clipId();this.skip.hidden=this.projection;
 }
 startCredits(){
  if(!this.state||this.state.creditsAt)return;
  clearTimeout(this.timer);for(const video of this.videos.values())video.pause();
  this.state={...this.state,creditsAt:Date.now(),error:false};this.render();this.onChange();
  this.creditsTimer=setInterval(()=>{if(this.state?.creditsAt&&Date.now()-this.state.creditsAt>=CREDITS_DURATION_MS)this.finish(true);},250);
 }
 play(cue){
  if(!PRESENTER_CUES[cue])return Promise.resolve(false);
  this.cancel();this.state={id:crypto.randomUUID(),cue,index:0,error:false};const result=new Promise(resolve=>this.resolve=resolve);
  this.part(0);this.skip.focus({preventScroll:true});window.scrollTo(0,0);return result;
 }
 arm(){clearTimeout(this.timer);this.timer=setTimeout(()=>this.problem(),15000);}
 problem(){if(!this.state)return;this.attempt++;clearTimeout(this.timer);for(const video of this.videos.values())video.pause();this.state.error=true;this.render();this.onChange();}
 async part(index){
  if(!this.state||this.projection)return;const attempt=++this.attempt;this.state={...this.state,index,error:false};
  for(const video of this.videos.values()){video.pause();video.currentTime=0;}this.render();this.onChange();this.arm();
  try{await this.videos.get(this.clipId()).play();if(attempt===this.attempt)this.onChange();}catch{if(attempt===this.attempt)this.problem();}
 }
 finish(done){
  if(!this.state&&!this.resolve)return;this.attempt++;clearTimeout(this.timer);clearInterval(this.creditsTimer);this.creditsTimer=null;this.creditsKey=null;for(const video of this.videos.values()){video.pause();video.currentTime=0;video.hidden=true;}
  this.state=null;this.render();this.onChange();const resolve=this.resolve;this.resolve=null;resolve?.(done);
 }
 cancel(){this.finish(false);}
 sync(state){
  if(!this.projection)return;
  if(!state||typeof state.id!=='string'||!PRESENTER_CUES[state.cue]?.clips[state.index]){this.cancel();return;}
  const changed=this.state?.id!==state.id||this.state?.index!==state.index;this.state=state;this.render();
  if(state.creditsAt){for(const video of this.videos.values())video.pause();return;}
  for(const [id,video] of this.videos)if(id!==this.clipId())video.pause();
  const video=this.videos.get(this.clipId()),time=Number.isFinite(state.time)?Math.max(0,state.time):0;
  if(video.readyState&&Number.isFinite(video.duration)&&(changed||Math.abs(video.currentTime-time)>.7))video.currentTime=Math.min(time,video.duration);
  if(state.playing&&!state.error)video.play().catch(()=>{this.status.textContent='Listen to the host through the room speakers. Video is unavailable on this display.';});else video.pause();
 }
}
