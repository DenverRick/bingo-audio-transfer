export const CHECK_MESSAGE='I heard someone shout Bingo! Please bring your card to the front to be checked. Everyone else, don\'t clear your cards yet';
export class ClaimCheckSound{
  constructor(onError=()=>{}){
    this.context=null;this.active=null;this.onError=onError;
    this.audio=new Audio('/audio/elevenlabs-selected/come-to-front-chris.mp3');this.audio.preload='auto';
    this.continuation=new Audio('/audio/elevenlabs-selected/not-quite-super-bingo.mp3');this.continuation.preload='auto';
    this.resultId=null;this.raspberry=null;this.resultPromise=null;this.resultResolve=null;this.resultTimer=null;
  }
  // Use the current game's caller (Laura in her games, Chris otherwise).
  // Opening a check plays "bring your card to the front" (Nov 29); a failed check plays "not quite".
  useCaller(caller){
    const suffix=caller==='laura'?'-laura':'';
    const checking='/audio/elevenlabs-selected/come-to-front-'+(caller==='laura'?'laura':'chris')+'.mp3',notQuite='/audio/elevenlabs-selected/not-quite-super-bingo'+suffix+'.mp3';
    if(!this.audio.src.endsWith(checking)){this.audio.src=checking;this.audio.load();}
    if(!this.continuation.src.endsWith(notQuite)){this.continuation.src=notQuite;this.continuation.load();}
  }
  start(check){
    this.stop();this.active=check.id;
    try{
      this.context??=new (window.AudioContext||window.webkitAudioContext)();
      this.context.resume().catch(()=>{});
      this.audio.currentTime=0;
      this.audio.play().catch(()=>{if(this.active===check.id)this.onError('The checking announcement could not play. Tell the room: '+CHECK_MESSAGE+'.');});
    }catch{this.onError('Check audio is unavailable. Tell the room: '+CHECK_MESSAGE+'.');}
  }
  reject(revealId){
    if(!this.active)return Promise.resolve(false);
    if(this.resultId===revealId)return this.resultPromise;
    this.cancelResult();this.resultId=revealId;
    this.resultPromise=new Promise(resolve=>this.resultResolve=resolve);
    const finish=ok=>{clearTimeout(this.resultTimer);const done=this.resultResolve;this.resultResolve=null;done?.(ok);};
    this.continuation.onended=()=>finish(true);
    this.resultTimer=setTimeout(()=>finish(false),20000);
    const active=this.active;
    this.audio.pause();this.audio.currentTime=0;
    const say=()=>{
      if(this.active!==active||this.resultId!==revealId)return;
      this.continuation.play().catch(()=>{if(this.active===active&&this.resultId===revealId)this.onError('The announcement could not play. Tell the room: Not quite a Geeks Super Bingo. Please keep your cards as they are—we’ll keep playing.');finish(false);});
    };
    const ctx=this.context;
    if(ctx?.state!=='running'){say();return this.resultPromise;}
    // A short, original lip-buzz sound, followed by the recorded announcement.
    const buzz=ctx.createOscillator(),flutter=ctx.createOscillator(),depth=ctx.createGain(),gain=ctx.createGain(),now=ctx.currentTime;
    buzz.type='sawtooth';buzz.frequency.setValueAtTime(65,now);buzz.frequency.linearRampToValueAtTime(42,now+.6);
    gain.gain.setValueAtTime(.08,now);gain.gain.setValueAtTime(.08,now+.5);gain.gain.linearRampToValueAtTime(0,now+.65);
    flutter.frequency.setValueAtTime(28,now);depth.gain.setValueAtTime(.045,now);
    flutter.connect(depth);depth.connect(gain.gain);buzz.connect(gain);gain.connect(ctx.destination);
    this.raspberry=buzz;
    buzz.onended=()=>{buzz.disconnect();flutter.disconnect();depth.disconnect();gain.disconnect();if(this.raspberry===buzz)this.raspberry=null;say();};
    flutter.start();buzz.start();flutter.stop(now+.65);buzz.stop(now+.65);return this.resultPromise;
  }
  cancelResult(){
    clearTimeout(this.resultTimer);this.resultResolve?.(false);this.resultResolve=null;this.continuation.onended=null;
    this.resultId=null;
    if(this.raspberry){try{this.raspberry.stop();}catch{}this.raspberry=null;}
    this.continuation.pause();this.continuation.currentTime=0;
  }
  stop(){this.active=null;this.cancelResult();this.audio.pause();this.audio.currentTime=0;}

}
