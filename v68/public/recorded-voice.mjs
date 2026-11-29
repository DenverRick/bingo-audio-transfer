import {ROUND_INTROS} from './round-announcements.mjs';
import {code} from './core.mjs';

export const ASH_VOICE='ash-recorded-v1';
const UPDATED_INTROS=new Set(['sixpack','c','crown','checkerboard','layercake','tictacdough']);
// Ash's pack is the backup voice. It must load completely before calling starts.
const ASH_CLIPS=[...Array.from({length:75},(_,i)=>i+1),'bingo','snacks',...Object.keys(ROUND_INTROS).map(id=>'intro:'+id)];
export const ASH_CLIP_COUNT=ASH_CLIPS.length;
export const hasAshRecording=call=>ASH_CLIPS.includes(call);

// Chris calls Games 1-3 and 7-9; Laura (Christina's voice) calls Games 4-6 and 10.
const LAURA_GAMES=new Set([4,5,6,10]);
export const callerForGame=number=>LAURA_GAMES.has(Number(number))?'laura':'chris';
// Chris's talk-back lines ("And you say?") play only the first time each number is called in the evening.
export const FIRST_TIME_PATTER=new Set([22,25,55,69]);
// Numbers where Chris's call has patter. A repeated call plays his plain version (audio/chris-plain-v1) instead.
export const PLAIN_REPEAT=new Set([3,4,7,8,9,11,12,13,14,16,17,18,21,22,25,29,30,33,35,36,38,41,42,44,45,46,48,49,50,52,53,57,59,62,64,65,66,68,71,72,74,75]);
// Game announcements written for the saved ten-game lineup: game number -> [pattern, file].
// A game whose pattern differs from this lineup falls back to Ash's generic announcement.
export const GAME_ANNOUNCEMENTS={1:['standard','game01-standard'],2:['sixpack','game02-sixpack'],3:['x','game03-x'],4:['c','game04-c'],5:['crown','game05-crown'],6:['checkerboard','game06-checkerboard'],7:['layercake','game07-layercake'],8:['largeframe','game08-largeframe'],9:['tictacdough','game09-tictacdough'],10:['blackout','game10-blackout']};
// Voice-only presenter moments, until the avatar videos are made.
// rules: Chris reads the rules of play before Game 1 (voice only, Rick's decision Nov 29).
// v2 opens "Before we begin" so it follows the welcome videos without a second greeting.
export const VOICE_CUES={rules:['rules-chris-v2'],takeover:['takeover-laura'],return:['return-chris'],finale:['finale-chris','finale-laura']};
const CALLER_CLIPS=[
  ...['chris','laura'].flatMap(caller=>Array.from({length:75},(_,i)=>caller+':'+(i+1))),
  ...[...FIRST_TIME_PATTER].map(n=>'chris-first:'+n),
  ...[...PLAIN_REPEAT].map(n=>'chris-plain:'+n),
  ...Object.keys(GAME_ANNOUNCEMENTS).map(game=>'announce:'+game),
  'bingo-laura',
  ...Object.values(VOICE_CUES).flat().map(id=>'presenter:'+id)
];
const CLIPS=[...ASH_CLIPS,...CALLER_CLIPS];
export const CALLER_CLIP_COUNT=CALLER_CLIPS.length;

function clipUrl(n){
  // Winner lines (Nov 29): the winner is already at the front, so no "come to the front".
  if(n==='bingo')return '/audio/elevenlabs-selected/winner-prize-chris-v2.mp3';
  if(n==='bingo-laura')return '/audio/elevenlabs-selected/winner-prize-laura-v3.mp3';
  if(n==='snacks')return '/audio/elevenlabs-selected/snack-break-chris.mp3';
  if(typeof n==='number')return '/audio/ash-v1/'+code(n)+'.mp3';
  const [kind,id]=n.split(':');
  if(kind==='intro')return '/audio/'+(UPDATED_INTROS.has(id)?'ash-intros-v2/':'ash-intros-v1/')+id+'.mp3';
  if(kind==='chris'||kind==='laura')return '/audio/'+kind+'-v1/'+code(Number(id))+'.mp3';
  if(kind==='chris-first')return '/audio/chris-v1/'+code(Number(id))+'-first.mp3';
  if(kind==='chris-plain')return '/audio/chris-plain-v1/'+code(Number(id))+'.mp3';
  if(kind==='announce')return '/audio/announce-v1/'+GAME_ANNOUNCEMENTS[id][1]+'.mp3';
  return '/audio/presenter-v1/'+id+'.mp3';
}
// Longest acceptable clip, in seconds: anything longer is treated as a bad file.
function maxSeconds(n){return typeof n==='number'||/^(chris|laura|chris-plain):/.test(n)?8:/^chris-first:/.test(n)?12:n==='presenter:rules-chris-v2'?120:30;}

// Decode the complete pack before enabling calls. Playback never fetches audio.
export class RecordedVoice {
  constructor(onChange=()=>{}) {
    this.onChange=onChange;this.buffers=new Map();this.context=null;
    this.state='idle';this.loading=null;this.current=null;this.generation=0;
  }
  // Ready means Ash's backup pack is complete. Missing Chris or Laura clips fall back to Ash.
  get ready(){return this.state==='ready'&&ASH_CLIPS.every(n=>this.buffers.has(n));}
  has(n){return this.buffers.has(n);}
  get callersLoaded(){return CALLER_CLIPS.filter(n=>this.buffers.has(n)).length;}
  get loadedCount(){return this.buffers.size;}
  get totalCount(){return CLIPS.length;}
  async prepare(){
    if(this.ready)return;
    if(this.loading)return this.loading;
    this.state='loading';this.onChange();
    this.loading=this.load().finally(()=>{this.loading=null;this.onChange();});
    return this.loading;
  }
  async load(){
    try {
      const AudioContext=window.AudioContext||window.webkitAudioContext;
      if(!AudioContext)throw Error('Recorded audio is unsupported');
      this.context ||= new AudioContext();
      let next=0;
      const worker=async()=>{
        while(next<CLIPS.length){
          const n=CLIPS[next++];if(this.buffers.has(n))continue;
          try {
            const response=await fetch(clipUrl(n),{signal:AbortSignal.timeout(15000)});
            if(!response.ok)throw Error('Recording unavailable');
            const buffer=await this.context.decodeAudioData(await response.arrayBuffer());
            if(!Number.isFinite(buffer.duration)||buffer.duration<=0||buffer.duration>maxSeconds(n))throw Error('Invalid recording');
            this.buffers.set(n,buffer);this.onChange();
          }catch{}
        }
      };
      await Promise.all(Array.from({length:5},worker));
      this.state=ASH_CLIPS.every(n=>this.buffers.has(n))?'ready':'error';
    }catch{this.state='error';}
  }
  stop(){
    this.generation++;
    if(this.current){const current=this.current;this.current=null;current.finish(false);}
  }
  async play(n){
    if(!this.ready||!this.buffers.has(n))throw Error('Recordings are not ready');
    this.stop();const generation=this.generation;
    await this.context.resume();
    if(generation!==this.generation)return false;
    if(this.context.state!=='running')throw Error('Audio could not start');
    return new Promise((resolve,reject)=>{
      const source=this.context.createBufferSource();source.buffer=this.buffers.get(n);
      source.connect(this.context.destination);
      let ended=false;
      const current={finish:(complete,error)=>{
        if(ended)return;ended=true;clearTimeout(timeout);source.onended=null;
        try{source.stop();}catch{}source.disconnect();
        if(this.current===current)this.current=null;
        if(error)reject(error);else resolve(complete);
      }};
      const timeout=setTimeout(()=>current.finish(false,Error('Audio did not finish')),Math.ceil((source.buffer.duration+5)*1000));
      this.current=current;source.onended=()=>current.finish(true);
      try{source.start();}catch(error){current.finish(false,error);}
    });
  }
}

// Pick the recording to play for a call or announcement in this game:
// the game's caller (Chris or Laura) when that clip loaded, otherwise Ash.
// patterDone lists the talk-back numbers Chris has already used this evening.
// repeat is true for the second saying of a call: Chris then says the number without patter.
export function chooseClip(n,{gameNumber,goal,practice=false,patterDone=[],repeat=false},has){
  const caller=practice?'chris':callerForGame(gameNumber);
  if(typeof n==='number'){
    if(repeat&&caller==='chris'&&PLAIN_REPEAT.has(n)&&has('chris-plain:'+n))return 'chris-plain:'+n;
    if(caller==='chris'&&FIRST_TIME_PATTER.has(n)&&!patterDone.includes(n)&&has('chris-first:'+n))return 'chris-first:'+n;
    return has(caller+':'+n)?caller+':'+n:n;
  }
  if(n==='bingo')return caller==='laura'&&has('bingo-laura')?'bingo-laura':'bingo';
  if(typeof n==='string'&&n.startsWith('intro:')){
    const planned=GAME_ANNOUNCEMENTS[gameNumber];
    if(!practice&&planned&&planned[0]===n.slice(6)&&planned[0]===goal&&has('announce:'+gameNumber))return 'announce:'+gameNumber;
  }
  return n;
}
