import {PublicWinnerScreen,announcedWinnerCard,restoreWinnerCard} from './public-winner.mjs?v=62';
import {PresenterCues} from './presenter-cues.mjs?v=63';
import {GameBackup} from './game-backup.mjs?v=66';
import {ManualCardCheck} from './manual-card-check.mjs';
import {MarqueeMusic} from './marquee-music.mjs?v=4';
import {GameMusic,musicCue,DEFAULT_LEVEL} from './game-music.mjs?v=1';
import {EventMarquee,showEventMarquee} from './event-marquee.mjs';
import {GameWelcome,needsWelcome} from './game-welcome.mjs';
import {ClaimCheckSound} from './claim-feedback.mjs?v=67';
import {PROGRAM_LENGTH,SUGGESTED_PROGRAM,programRounds,activeProgram,nextProgramRound,superBingoPrize,prizeTable,validPlayerCount,validBlackoutPrize,DEFAULT_PLAYERS,ENTRY_FEE,MIN_PLAYERS,MAX_PLAYERS} from './game-program.mjs';
import {cardRequest,setupCardLibrary} from './card-library.mjs?v=77';
import {setupCardAssignments} from './card-assignments.mjs?v=57';
import {checkCard,cardErrors,checkManualClaim,eligibleNumbers,winningPatternPossible} from './card-rules.mjs';
import {getTestCard,TEST_CARD_COUNT} from './test-cards.mjs';
import {nextDrawTiming} from './adaptive-pacing.mjs';
import {CageAnimation} from './cage-animation.mjs';
import {setupOffline} from './offline.mjs';
import {ROUND_INTROS,roundIntro} from './round-announcements.mjs';
import {GOALS,getGoal,goalExample,goalPreview,CageSound} from './game-goals.mjs';
import {ASH_VOICE,CALLER_CLIP_COUNT,RecordedVoice,FIRST_TIME_PATTER,VOICE_CUES,callerForGame,chooseClip} from './recorded-voice.mjs?v=67';
import {WinnerSound} from './winner-sound.mjs';
import {WinnerCelebration,WINNER_DISPLAY_MS} from './winner-celebration.mjs';
import {code,draw,parseCodes,verify,tieResult,tiePlayer,createTie,restoreTie,verifiedPlayer,tieReady,validGame,LETTERS} from './core.mjs';
const $=id=>document.getElementById(id);
const projection=new URLSearchParams(location.search).get('view')==='projection';
const KEY='hilltop-bingo-v1', SET='hilltop-bingo-settings-v1', PROGRAM='hilltop-bingo-program-v1';
const PAYOUT_BREAK_MS=120000; // 2-minute payout break (Rick, Nov 30)
const DESK_PRACTICE_CARD_COUNT=6;
let savedProgram=programRounds(savedRead(PROGRAM));
let game={number:1,called:[],tie:null,goal:null,goalLocked:false,prepared:false}, settings={voice:'',repeatDelay:0,nextDelay:7,rate:.85,cageSound:true};
// hideGoal: keep Game 1 off the public screen during the welcome and rules.
// rulesCue: {at, ms} while Chris reads the rules, so the public screen can scroll the text in step.
let hideGoal=false,rulesCue=null;
let running=false,busy=false,owner=false,epoch=0,phase='Ready when you are',due=0;
let channel=null,wake=null,publicDisplaySeen=0;
let openingTransition=false,checkingPublicDisplay=false;
const displayChecks=new Map();
let autoAdvanceArmed=false,autoAdvanceBusy=false,payoutVisible=false;
let latestSeen=Date.now(), projectionConnected=false;
let checkingPlayer=null,checkedRaw=null,cardEntries=[];
let registeredCard=null,cardReveal=null,renderedCardReveal=null;
let pairActive=false,pauseRequested=false,drawScene=null;
const cageAnimation=projection?new CageAnimation($('drawScene')):null;
let announcement=null;
// Cloud backup of the caller's saved game, so another laptop can take over (caller window only).
const gameBackup=projection?null:new GameBackup({summary:()=>({game:game.number,calls:game.called.length,goal:getGoal(game.goal)?.name||null,winner:!!game.announced}),onChange:()=>renderBackup()});
const timers=new Set();
const ash=new RecordedVoice(()=>renderStatus());
const winnerSound=new WinnerSound();
const winnerCelebration=new WinnerCelebration({panel:$('celebration'),message:$('winnerMessage'),prize:$('winnerPrizeInstruction'),countdown:$('winnerCountdown'),confetti:$('confetti')});
const publicWinner=projection?new PublicWinnerScreen({celebration:winnerCelebration,drawCard:drawStoredCard}):null;
const eventMarquee=projection?new EventMarquee():null;
const marqueeMusic=projection?null:new MarqueeMusic({panel:$('marqueeMusic'),button:$('playMarqueeMusic'),volume:$('marqueeMusicVolume'),label:$('marqueeMusicLevel'),status:$('marqueeMusicStatus')});
// Rick N's music beds under the caller (caller window only). The cue follows the game:
// game bed while calling, Bed 4 while a card is checked, Bed 5 after a winner, the ending track after the finale.
const gameMusic=projection?null:new GameMusic({
 cue:()=>musicCue({practice:!!game.practice,marquee:showEventMarquee(game,opening.active),video:opening.active||presenters.active,
  announced:!!game.announced,finale:isFinale(),checking:!$('verification').hidden||(!!game.tie&&!game.announced),
  inGame:!!game.prepared||!!game.introId,number:game.number}),
 speaking:()=>!!ash.current||!!(claimCheckSound&&(!claimCheckSound.audio.paused||!claimCheckSound.continuation.paused)),
 onChange:()=>renderGameMusic()
});
function isFinale(){return !game.practice&&(game.number===PROGRAM_LENGTH||game.goal==='blackout'&&(activeProgram(game.program)?!nextProgramRound(game):false));}
function renderGameMusic(){
 if(!gameMusic)return;
 $('gameMusic').checked=settings.gameMusic===true;$('gameMusic').disabled=!owner;
 $('gameMusicLevel').value=Math.round(gameMusic.level*100);$('gameMusicLevelValue').textContent=Math.round(gameMusic.level*100)+'%';
 $('gameMusicStatus').textContent=gameMusic.error?'Music could not play. Click Start calling or toggle music off and on; the game can continue.':gameMusic.enabled?'On · drops under the caller’s voice':settings.gameMusic===true?'On · starts with your next click':'Off';
}
const opening=new GameWelcome({projection,onChange:()=>{if(!projection){renderStatus();publish();}}});
const presenters=new PresenterCues({projection,onChange:()=>{if(!projection){renderStatus();publish();}}});
const claimCheckSound=projection?null:new ClaimCheckSound(notice);
function stopClaimCheck(){claimCheckSound?.stop();}
const cageSound=new CageSound(()=>{settings.cageSound=false;$('cageSound').checked=false;notice('Cage sound is unavailable. Number calling can continue.');});
let renderedGoal,setupOpen=false,draftGoal=null,draftMode='clear',draftNumber='1';
function notice(message){$('notice').textContent=message;$('notice').hidden=!message;}
function openingNotice(message){const status=$('openingTransitionStatus');status.textContent=message;status.hidden=!message;}
function confirmPublicDisplay(){
 if(!channel)return Promise.resolve(false);
 return new Promise(resolve=>{
  const id=crypto.randomUUID();
  const timer=setTimeout(()=>{displayChecks.delete(id);resolve(false);},3000);
  displayChecks.set(id,()=>{clearTimeout(timer);displayChecks.delete(id);resolve(true);});
  channel.postMessage({type:'projection-check',id});
 });
}
async function checkWelcomeConnection(){
 if(checkingPublicDisplay||!opening.active||opening.state.error||Date.now()-publicDisplaySeen<4500)return;
 checkingPublicDisplay=true;const id=opening.state.id;
 try{if(!await confirmPublicDisplay()&&opening.state?.id===id){opening.problem();notice('Public display disconnected. Reopen projection, then retry the welcome or skip.');}}
 finally{checkingPublicDisplay=false;}
}
function savedRead(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function validGameNumber(value){return Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=999;}
function gameNumber(value){return validGameNumber(value)?Number(value):1;}
function nextGameNumber(){if(game.practice)return String(gameNumber(game.number));return String(Math.min(999,gameNumber(game.number)+(game.prepared||game.announced?1:0)));}
const restored=savedRead(KEY);
if(validGame(restored)) game={number:gameNumber(restored.number),practice:restored.practice===true,welcomeDone:restored.welcomeDone===true,lastCallComplete:restored.lastCallComplete===true,lastCallFinishedAt:restored.lastCallFinishedAt,called:restored.called,tie:restoreTie(restored.tie,restored.called),announced:restored.announced===true,goal:getGoal(restored.goal)?.id||null,goalLocked:!!restored.goalLocked&&!!getGoal(restored.goal),prepared:restored.prepared!==undefined?restored.prepared===true:restored.called.length>0,introId:restored.introId==='blackout-keep'?'blackout':ROUND_INTROS[restored.introId]?restored.introId:null,cardMode:'clear',program:activeProgram(restored.program),testCards:restored.practice===true&&restored.testCards===true,testCardCount:restored.testCardCount===DESK_PRACTICE_CARD_COUNT?DESK_PRACTICE_CARD_COUNT:undefined,payoutEndsAt:restored.payoutEndsAt,payoutHeldMs:Number.isFinite(restored.payoutHeldMs)?restored.payoutHeldMs:null,winnerAt:restored.winnerAt,winnerCard:restoreWinnerCard(restored),presenterDone:Array.isArray(restored.presenterDone)?restored.presenterDone.filter(x=>['rules','takeover','return','finale','closing'].includes(x)):[],patterDone:Array.isArray(restored.patterDone)?restored.patterDone.filter(n=>FIRST_TIME_PATTER.has(n)):[]};
setupOpen=!!game.announced||!game.prepared||game.program?.index===-1;draftGoal=game.introId?game.goal:null;draftMode=game.introId?game.cardMode:'clear';draftNumber=game.introId?String(game.number):nextGameNumber();loadProgramDraft();
if(game.called.length)phase='Paused — saved game restored';
const prefs=savedRead(SET);if(prefs) settings={...settings,...prefs};
if(settings.voice!==ASH_VOICE||settings.premiumVoiceVersion!==2){settings.voice=ASH_VOICE;settings.premiumVoiceVersion=2;try{localStorage.setItem(SET,JSON.stringify(settings));}catch{}}
settings.repeatDelay=Math.max(0,Math.min(15,settings.repeatDelay!==null&&settings.repeatDelay!==''&&Number.isFinite(Number(settings.repeatDelay))?Number(settings.repeatDelay):0));settings.nextDelay=Math.max(2,Math.min(60,Number(settings.nextDelay)||7));settings.rate=[.75,.85,1].includes(Number(settings.rate))?Number(settings.rate):.85;settings.prizePlayers=validPlayerCount(settings.prizePlayers)?settings.prizePlayers:DEFAULT_PLAYERS;
settings.blackoutPrize=validBlackoutPrize(settings.blackoutPrize)?settings.blackoutPrize:null;
function persist(){try{localStorage.setItem(KEY,JSON.stringify(game));$('saveStatus').textContent='Game saved in this browser';if(owner)gameBackup?.schedule();return true;}catch{$('saveStatus').textContent='Game could not be saved';notice('Browser storage is unavailable. Calling is paused to protect the game history.');return false;}}
function snapshot(){return {type:'state',welcome:opening.snapshot(),presenter:presenters.snapshot(),game,running,busy,phase,due,drawScene,pauseRequested,announcement,setupOpen,draftGoal,draftMode,draftNumber,cardReveal,showSuperBingoPrizes:settings.showSuperBingoPrizes===true,prizePlayers:settings.prizePlayers,blackoutPrize:settings.blackoutPrize,hideGoal,rulesCue,autoAdvanceArmed,time:Date.now()};}
function publish(){channel?.postMessage(snapshot());}
function setPhase(value,seconds=0){phase=value;due=seconds?Date.now()+seconds*1000:0;renderStatus();publish();}
function drawGoalDiagram(diagram,cells,label){
  diagram.replaceChildren();
  diagram.setAttribute('aria-label',label);
  for(let i=0;i<25;i++){
    const cell=document.createElement('span');
    cell.classList.toggle('marked',cells.includes(i));
    cell.classList.toggle('free',i===12);
    cell.textContent=i===12?'★':'';
    cell.setAttribute('aria-hidden','true');
    diagram.append(cell);
  }
}
// Prize money: the caller types the paid head count from Hilltop Events check-in.
// Public screen: hide the Game 1 banner until it is announced, and scroll the rules while Chris reads them.
// Multiple-bingo and tie-break announcements (Rick, Nov 30), in the current game's caller voice.
function sayLine(name){
  try{const a=new Audio('/audio/elevenlabs-selected/'+name+'-'+(callerForGame(game.number)==='laura'?'laura':'chris')+'.mp3');
  return a.play().then(()=>new Promise(done=>{a.onended=done;a.onerror=done;setTimeout(done,9000);})).catch(()=>{notice('Tell the room: '+(name==='tie-break'?'We have a tie! Time for a tie-break.':'We have multiple bingos called! Please bring all your cards to the front.'));});}
  catch{return Promise.resolve();}
}
// A claim is named by its card number (no player names).
function claimLabel(p){return p?.claim?.card?'Card '+p.claim.card.number:p?.failedCard?'Card '+p.failedCard:'Claim '+((game.tie?.players.indexOf(p)??0)+1);}
function renderPublicIntro(){
  if(!projection)return;
  document.body.classList.toggle('goal-hidden',hideGoal);
  const scroll=$('rulesScroll'),text=$('rulesScrollText'),on=!!rulesCue;
  scroll.hidden=!on;document.body.classList.toggle('rules-active',on);
  if(on&&text.dataset.at!==String(rulesCue.at)){text.dataset.at=String(rulesCue.at);text.style.animation='none';void text.offsetWidth;text.style.animation='rules-scroll '+rulesCue.ms+'ms linear forwards';text.style.animationDelay=-Math.max(0,Date.now()-rulesCue.at)+'ms';}
  if(!on){text.style.animation='none';text.dataset.at='';}
}
function renderPrizeMoney(){
  const t=prizeTable(settings.prizePlayers,settings.blackoutPrize),money=n=>'$'+n.toLocaleString('en-US');
  $('prizeBreakdownPlayers').textContent=t.players;
  if(document.activeElement!==$('prizePlayers'))$('prizePlayers').value=t.players;
  $('prizePlayers').disabled=!owner||running;
  if(document.activeElement!==$('blackoutPrize'))$('blackoutPrize').value=settings.blackoutPrize??'';
  $('blackoutPrize').placeholder=String(prizeTable(settings.prizePlayers).prizes.at(-1));$('blackoutPrize').disabled=!owner||running;
  $('prizeMoneySummary').textContent=t.players+' players · '+money(t.total)+' in prizes';
  $('prizeTotals').textContent='Entries '+money(t.entries)+' ('+t.players+' × '+money(ENTRY_FEE)+') · Prizes '+money(t.total)+' · House keeps '+money(t.house)+' ('+Math.round(t.house/t.entries*1000)/10+'%)'+(t.players<MIN_PLAYERS?' · Fewer than '+MIN_PLAYERS+' players: the rule is to cancel the event':'');
  $('prizeList').replaceChildren(...t.prizes.map((p,i)=>{const li=document.createElement('li');li.textContent='Game '+(i+1)+': '+money(p);return li;}));
}
function renderGoal(){
  const preview=setupOpen&&!!getGoal(draftGoal)&&!game.introId&&!(game.announced&&busy);
  const goal=getGoal(preview?draftGoal:game.goal);
  const program=activeProgram(game.program);
  const planned=program&&(preview||program.index>=0);
  const round=preview&&validGameNumber(draftNumber)?Number(draftNumber):gameNumber(game.number);
  const showExamples=!!goal&&(preview||(!game.goalLocked&&!game.announced&&(!!game.introId||game.prepared)))&&!drawScene&&!cardReveal;
  const prize=settings.showSuperBingoPrizes===true&&goal&&(!game.practice||preview)?superBingoPrize(round,settings.prizePlayers,settings.blackoutPrize):null;
  $('gameNumber').textContent=game.practice&&!preview?'Practice':'Game '+round+(planned?' of '+PROGRAM_LENGTH:'');
  $('roundPrize').hidden=!prize;
  $('roundPrize').textContent=prize?'$'+prize+' prize':'';
  $('gameGoal').value=draftGoal||'';
  $('gameGoal').disabled=!owner||busy||!!game.introId||!!program;
  $('showSuperBingoPrizes').checked=settings.showSuperBingoPrizes===true;
  $('showSuperBingoPrizes').disabled=!owner||busy||running;
  renderPrizeMoney();
  document.body.classList.toggle('showing-goal-examples',showExamples);
  const example=goalExample(goal?.id,preview?0:game.called.length);
  const goalKey=[example.index,goal?.id,game.announced,preview,draftMode,game.cardMode,setupOpen,game.goalLocked,showExamples].join(':');
  if(renderedGoal===goalKey)return;renderedGoal=goalKey;
  $('goalEyebrow').textContent=preview?'NEXT GAME — PREVIEW':'GAME TO WIN';
  $('goalName').textContent=goal?.name||(game.announced?'Game complete':'Choose a game to begin');
  $('goalRule').textContent=goal?.rule||(game.announced?'The host is preparing the next game.':'The host will select the winning pattern before calling.');
  $('publicCardInstruction').hidden=!(preview||game.cardMode&&!game.goalLocked&&!game.announced);
  $('publicCardInstruction').textContent=preview?'Wait for the host’s announcement.':'New game — clear your cards.';
  const exampleText=example.total>1?'Examples of winning patterns · '+(example.index+1)+' of '+example.total+'. Any one counts.':goal?.example||'';
  $('goalExample').textContent=showExamples?(example.total>1?'Complete any one valid pattern.':''):(goal?exampleText:'');
  $('goalDiagram').hidden=!goal||showExamples;
  if(goal&&!showExamples)drawGoalDiagram($('goalDiagram'),example.cells,goal.name+'. '+goal.rule+' '+exampleText+' Center square is free.');
  const examples=$('goalExamples');
  examples.hidden=!showExamples;
  examples.replaceChildren();
  if(showExamples)for(const {label,cells} of goalPreview(goal.id)){
    const card=document.createElement('figure');
    const diagram=document.createElement('div');diagram.className='goal-diagram';diagram.setAttribute('role','img');
    drawGoalDiagram(diagram,cells,(label||goal.name)+' winning pattern. The center square is free.');
    card.append(diagram);
    if(label){const caption=document.createElement('figcaption');caption.textContent=label;card.append(caption);}
    examples.append(card);
  }
  $('patternHelp').textContent=(goal?'Goal: '+goal.name+'. ':'')+'Check the physical pattern, including free space if used. Check every claimed bingo before announcing a winner.';
}
function noNumbersRemaining(){return eligibleNumbers(game.goal).every(n=>game.called.includes(n));}
function renderCage(){
  const spinning=!!drawScene&&!drawScene.number&&Date.now()<drawScene.revealAt;
  const waitingForPlayoff=game.tie?.started&&game.called.length===game.tie.claimCalled.length&&!game.tie.redraws?.length;
  const latest=waitingForPlayoff?null:game.tie?.started&&game.tie.lastBall?game.tie.lastBall:game.called.at(-1);
  cageAnimation?.update(drawScene,latest,latest?code(latest):'');
  $('cage').classList.toggle('spinning',spinning);
  $('cageLabel').textContent=spinning?'Drawing the next number…':noNumbersRemaining()?'All numbers drawn':game.announced?'Winner announced':running||busy?'Number drawn':game.called.length?'Cage paused':'Ready to draw';
  if(owner&&settings.cageSound&&spinning)cageSound.start();else cageSound.stop();
}
function renderPayoutBreak(){
  const visible=game.announced&&Number.isFinite(game.payoutEndsAt)&&game.payoutEndsAt>0;
  $('payoutBreak').hidden=!visible;
  $('snackBreakReminder').hidden=!visible;
  document.body.classList.toggle('payout-active',visible);
  if(visible&&!payoutVisible&&!projection){$('payoutBreak').focus({preventScroll:true});window.scrollTo(0,0);}
  payoutVisible=visible;
  if(!visible)return;
  // While the automatic start is held, show the frozen time left.
  const held=Number.isFinite(game.payoutHeldMs);
  const seconds=Math.max(0,Math.ceil((held?game.payoutHeldMs:game.payoutEndsAt-Date.now())/1000));
  const time=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  const status=autoAdvanceArmed?(seconds?'Next game starts automatically after payout':'Starting the next game…'):(held?'Automatic start held · clock paused — resume when ready':'Automatic start held — resume when ready');
  if($('payoutBreakStatus').textContent!==status)$('payoutBreakStatus').textContent=status;
  if($('payoutBreakTime').textContent!==time)$('payoutBreakTime').textContent=time;
  $('endPayoutBreak').disabled=!owner||busy&&!presenters.active;
  $('holdPayoutBreak').disabled=!owner||busy;
  $('holdPayoutBreak').textContent=autoAdvanceArmed?'Hold automatic start':'Resume automatic start';
}
function renderStatus(){
  renderBackup();
  document.body.classList.toggle('preparing-opening',needsWelcome(game)&&!opening.active);
  eventMarquee?.show(showEventMarquee(game,opening.active));
  marqueeMusic?.setAvailable(owner&&!busy&&!running&&!game.practice&&showEventMarquee(game,opening.active));
  if(!projection){
    const connected=Date.now()-publicDisplaySeen<4500;
    $('openingDisplayStatus').textContent=connected?'Public display connected · marquee and welcome appear there':'Public display not connected · open it before the welcome';
  }
  document.body.classList.toggle('calling-active',running||busy);
  renderPayoutBreak();
  renderGoal();renderCage();renderNextGame();renderCardReveal();renderPublicPlayoff();
  publicWinner?.render({game,announcement,cardReveal,presenter:presenters.state,busy,running,opening:opening.active,autoAdvanceArmed});
  $('voiceSummary').textContent='Chris and Laura'+' · '+(settings.repeatDelay===0?'Say once':'Repeat '+settings.repeatDelay+'s')+' · Next '+settings.nextDelay+'s · Cage sound '+(settings.cageSound?'on':'off');
  $('cageSound').disabled=!owner;renderGameMusic();
  $('cardLibraryButton').disabled=!owner;
  $('newSession').disabled=!owner||running||busy||autoAdvanceBusy;

  const possible=winningPatternPossible(game.called,game.goal);
  $('winnerPossibility').hidden=setupOpen||!game.prepared||!!game.announced;
  $('winnerPossibility').classList.toggle('possible',possible);
  $('winnerPossibilityValue').textContent=possible?'✓ Yes':'Not yet';
  $('phase').textContent=phase+(pauseRequested?' — pause requested':'');
  $('gameStatus').textContent=game.announced?'Winner announced':setupOpen?'Preparing game':pauseRequested?'Finishing call':game.tie?'Tie-break':running?'Calling':noNumbersRemaining()?'All eligible numbers called':game.called.length?'Paused':'Ready to play';
  $('callCaption').textContent=game.tie?'Tie-break in progress':drawScene?.adaptive&&!drawScene.number?'Time to mark your cards and call bingo.':running?'Listen for the call.':game.called.length?'Take your time.':'Let’s play bingo.';
  $('countdown').textContent=setupOpen?'Calling stays paused while you prepare the room.':pauseRequested?(settings.repeatDelay===0?'Finishing this call, then pausing.':'Finishing both calls, then pausing.'):due?Math.max(0,Math.ceil((due-Date.now())/1000))+' seconds':busy?'Listen for the number.':noNumbersRemaining()?'Every eligible number has been called.':game.called.length?'Resume when the room is ready.':'Choose a voice and test the room audio.';
  const recorded=settings.voice===ASH_VOICE;
  const audioBlocked=recorded&&!ash.ready;
  const blocked=!owner||running||busy;
  $('audioStatus').textContent=recorded?(ash.ready?(ash.callersLoaded<CALLER_CLIP_COUNT?(CALLER_CLIP_COUNT-ash.callersLoaded)+' Chris and Laura recordings could not load. Ash will fill in for those.':'Chris and Laura recordings loaded.'):ash.state==='error'?'The backup recordings could not all load. Retry before calling.':'Loading Chris and Laura recordings: '+ash.loadedCount+' of '+ash.totalCount+'…'):'Using this computer’s voice. Test the room audio before calling.';
  $('audioStatus').hidden=recorded&&ash.ready&&ash.callersLoaded===CALLER_CLIP_COUNT||!recorded;
  $('retryAudio').hidden=!recorded||ash.state!=='error';$('retryAudio').disabled=blocked;
  $('voiceHelp').textContent='Chris calls Games 1–3 and 7–9. Laura calls Games 4–6 and 10. Ash fills in for any recording that is missing.';
  $('start').disabled=blocked||audioBlocked||!!game.tie||game.announced||setupOpen||!game.prepared||noNumbersRemaining()||!getGoal(game.goal)||!$('verification').hidden;
  $('start').textContent=game.called.length?'Resume calling':'Start calling';
  $('pause').disabled=!owner||pauseRequested||(!running&&!busy);
  $('pause').textContent=pauseRequested?'Pause requested':'Pause';
  $('check').disabled=!owner||setupOpen||!!game.announced||opening.active;
  $('newGame').disabled=!owner||busy||!!game.tie||!$('verification').hidden;
  $('newGame').hidden=setupOpen||!!game.announced||activeProgram(game.program)?.index===PROGRAM_LENGTH-1;
  $('newGame').textContent=activeProgram(game.program)?'Next planned game':'New game';
  $('callingActions').hidden=setupOpen||!!game.announced;
  $('tieSetup').disabled=!owner;
  const claimCalled=checkingPlayer?game.tie.claimCalled:game.called;
  if(!$('manualCardCheck').hidden)manualCard.render(claimCalled,game.goal,owner);
  ['voice','rate','repeatDelay','nextDelay','testVoice'].forEach(id=>$(id).disabled=blocked);
  $('testVoice').disabled=blocked||audioBlocked||!$('verification').hidden;
  $('rateLabel').textContent=recorded?'Recorded pace':'Speaking speed';$('rate').disabled=blocked||recorded;$('rate').value=recorded ? .85 : settings.rate;
  const t=game.tie;
  const checking=!$('verification').hidden;
  $('impossibleBingo').hidden=!checking||!getGoal(game.goal)||winningPatternPossible(claimCalled,game.goal);
  const failedClaim=checking&&(registeredCard?!checkCard(registeredCard.cells,claimCalled,game.goal).valid:manualCard.cells.some(n=>n!==null)&&!manualCard.check(claimCalled,game.goal).valid);
  $('rejectClaim').hidden=!failedClaim||!!checkingPlayer||!!game.tie;
  $('rejectClaim').disabled=blocked||!failedClaim;
  // A tied claim whose card does not win can be removed right from the check screen (Rick, Nov 30).
  $('removeFailedClaim').hidden=!failedClaim||!checkingPlayer||!game.tie||!!game.tie.started;
  $('removeFailedClaim').disabled=blocked;
  $('addPlayer').disabled=blocked||!t||t.started||checking;
  $('startTie').disabled=blocked||!tieReady(t)||checking;
  $('tieDraw').disabled=blocked||audioBlocked||!t?.started||!tieReady(t)||!!t?.winner||t?.awaiting||checking||(t?.redraws?.length>=75);
  $('applyRound').disabled=blocked||!t?.awaiting||!tieReady(t)||checking||tieResult(t.players).status==='pending';
  document.querySelectorAll('[data-player]').forEach(b=>{const p=t?.players.find(p=>p.id===Number(b.dataset.player));b.disabled=blocked||checking||!t?.awaiting||!tieReady(t)||!p?.active||!!p?.claim?.card||!!t?.winner;b.setAttribute('aria-pressed',String(p?.match===(b.dataset.match==='yes')));});
  document.querySelectorAll('[data-check-card]').forEach(b=>b.disabled=blocked||checking||!!t?.winner||(t?.started&&verifiedPlayer(t.players.find(p=>p.id===Number(b.dataset.checkCard)),t.claimCalled)));
  document.querySelectorAll('[data-remove-player],[data-player-name]').forEach(e=>e.disabled=blocked||checking||!!t?.started);
  $('patternConfirmed').disabled=blocked||checkedRaw===null||!!game.announced||!!registeredCard;
  $('patternConfirmationLabel').hidden=!!registeredCard;
  $('confirmCard').hidden=!checkingPlayer;
  $('confirmCard').disabled=blocked||checkedRaw===null||!$('patternConfirmed').checked||!!game.announced||!!registeredCard&&(!cardReveal||Date.now()<cardReveal.endsAt);
  $('endTie').disabled=blocked;
  const checkedCard=!t&&checkedRaw!==null&&checkedRaw===claimRaw()&&checking&&verify(checkedRaw,game.called).valid&&(registeredCard?checkCard(registeredCard.cells,game.called,game.goal).valid:manualCard.check(game.called,game.goal).valid);
  const singleClaim=!!t&&!t.started&&t.players.length===1&&verifiedPlayer(t.players[0],t.claimCalled);
  const resolvedTie=singleClaim||!!t?.winner&&t.players.filter(p=>p.active).length===1&&t.players.some(p=>p.active&&p.id===t.winner)&&t.players.length>=2&&t.players.every(p=>verifiedPlayer(p,t.claimCalled));
  const revealComplete=!registeredCard||cardReveal?.valid&&Date.now()>=cardReveal.endsAt&&cardReveal.card.number===registeredCard.number;
  const eligible=resolvedTie||(checkedCard&&$('patternConfirmed').checked&&revealComplete);
  $('winnerPanel').hidden=!resolvedTie||!!game.announced;
  const announceHome=!t&&checking&&!game.announced?$('singleWinnerAction'):$('winnerActions');
  if($('announceWinner').parentElement!==announceHome)announceHome.append($('announceWinner'));
  $('announceWinner').hidden=!!game.announced;
  $('announceWinner').textContent=announceHome===$('singleWinnerAction')?'We have a winner · announce':'Announce winner';
  $('announceWinner').disabled=blocked||audioBlocked||!eligible||!!game.announced;
  $('winnerHelp').textContent='Every claimed card is verified and the tie-break has one winner. Announce when the room is ready.';
}
function renderTie(){
  const t=game.tie,active=t.players.filter(p=>p.active),focusId=document.activeElement?.id;
  $('tiePlayers').replaceChildren();
  t.players.forEach(p=>{
    const verified=verifiedPlayer(p,t.claimCalled),row=document.createElement('section');
    row.className='tie-player'+(verified?' verified':'')+(!p.active?' eliminated':'');row.dataset.playerId=p.id;
    const title=document.createElement('h3');title.id='player-title-'+p.id;title.textContent=claimLabel(p);row.append(title);row.setAttribute('aria-labelledby',title.id);
    const status=document.createElement('p');status.className='player-status';status.textContent=t.winner===p.id?'Winner':!p.active?'Out of this tie-break':!verified?(p.failedCard||p.claim?'Not a winning card · remove it':'Not checked yet'):!t.started?'Bingo verified':t.awaiting?(p.match===null?'Waiting for card check':p.match?'Has a match selected':'No match selected'):'Still in';row.append(status);
    const actions=document.createElement('div');actions.className='player-actions';
    if(!t.started||!verified){const check=document.createElement('button');check.id='check-card-'+p.id;check.dataset.checkCard=p.id;check.textContent=verified?'Recheck card':'Check this card';check.onclick=()=>openCardCheck(p.id);actions.append(check);}
    if(!t.started){const remove=document.createElement('button');remove.dataset.removePlayer=p.id;remove.textContent='Remove';remove.onclick=()=>{t.players=t.players.filter(other=>other.id!==p.id);persist();render();publish();$('addPlayer').focus();};actions.append(remove);}
    row.append(actions);
    if(t.started&&p.active&&!t.winner&&!p.claim?.card){const matches=document.createElement('div');matches.className='match-actions';for(const [value,label] of [['yes','Has a match'],['no','No match']]){const b=document.createElement('button');b.id='match-'+p.id+'-'+value;b.dataset.player=p.id;b.dataset.match=value;b.textContent=label;b.onclick=()=>{
      if(b.disabled)return;p.match=value==='yes';persist();render();publish();};matches.append(b);}row.append(matches);}
    $('tiePlayers').append(row);
  });
  $('addPlayer').hidden=t.started;$('startTie').hidden=t.started;
  $('tieDraw').hidden=!t.started||t.awaiting||!!t.winner;$('applyRound').hidden=!t.awaiting||!!t.winner;
  $('tieTitle').textContent=t.started?'Tie-break':'Multiple bingos';
  $('tieInstructions').textContent=t.started?'Keep the same cards. '+active.length+' of '+t.players.length+' cards remain.':
    'Check each card, one at a time. '+t.players.filter(p=>verifiedPlayer(p,t.claimCalled)).length+' of '+t.players.length+' cards verified. Remove any card that does not win. One card left: We have a winner. Two or more: Start tie-break.';
  let message=t.message;
  if(!t.winner&&noNumbersRemaining()&&!t.awaiting&&t.started)message+=' Every number has been called, so tie-break numbers are drawn again from all 75.';
  else if(t.awaiting&&tieReady(t)){const checked=active.filter(p=>typeof p.match==='boolean').length;message='Checking '+code(t.lastBall??game.called.at(-1))+': '+checked+' of '+active.length+' cards recorded. '+(checked===active.length?'Review the selections, then apply round results.':'Check every remaining card before continuing.');}
  else if(!t.started&&tieReady(t))message='Every card is verified. Start the tie-break when all claiming players are included.';
  else if(!t.started&&t.players.length===1&&verifiedPlayer(t.players[0],t.claimCalled))message=claimLabel(t.players[0])+' is the only winning card. Choose Announce winner.';
  else if(!t.started&&!t.players.length)message='No winning cards. End this check and keep playing.';
  $('tieResult').textContent=message;
  if(focusId)$(focusId)?.focus({preventScroll:true});
}
function render(){
  // During a tie-break the big box shows the tie-break ball (drawn fresh from all 75), not the last game call.
  const inTie=!!game.tie?.started,tieBalls=game.tie?.redraws||[];
  const last=inTie?tieBalls.at(-1):game.called.at(-1);
  $('current').replaceChildren();
  if(last){const letter=document.createElement('span');letter.className='call-letter';letter.textContent=code(last)[0];const number=document.createElement('span');number.textContent=String(last);$('current').append(letter,number);}else $('current').textContent='—';$('callLabel').textContent=inTie?(last?'TIE-BREAK BALL':'TIE-BREAK · FIRST BALL NEXT'):last?'LATEST CALL':'READY FOR THE FIRST CALL';
  const pool=eligibleNumbers(game.goal),allowed=new Set(pool),calledCount=pool.filter(n=>game.called.includes(n)).length;
  $('count').textContent=calledCount+' of '+pool.length+' eligible numbers called';$('remaining').textContent=(pool.length-calledCount)+' remaining';
  $('unusedNumbersKey').hidden=pool.length===75;
  $('drawLetters').textContent=pool.length===75?'All B I N G O numbers are used.':'This game draws only '+[...new Set(pool.map(n=>code(n)[0]))].join(' · ')+'. Gray numbers are not used.';
  document.querySelectorAll('.ball').forEach(b=>{const n=Number(b.dataset.n),called=game.called.includes(n),unused=!allowed.has(n);b.classList.toggle('called',called);b.classList.toggle('latest',n===last);b.classList.toggle('unused',unused);b.setAttribute('aria-label',code(n)+(unused?', not used in this game':n===last?', latest call':called?', called':', not called'));});
  document.querySelectorAll('.board-row').forEach((row,col)=>row.querySelector('.letter').classList.toggle('unused',!pool.some(n=>Math.floor((n-1)/15)===col)));
  $('recent').replaceChildren();const recent=(inTie?tieBalls:game.called).slice(0,-1).slice(-5).reverse();
  if(!recent.length)$('recent').textContent='Your last five calls appear here';
  recent.forEach(n=>{const e=document.createElement('span');e.textContent=code(n);$('recent').append(e);});
  $('tiePanel').hidden=!game.tie||!!game.announced;
  renderPublicIntro();
  if(game.tie)renderTie();
  renderStatus();
}
for(let r=0;r<5;r++){
 const row=document.createElement('div');row.className='board-row';row.setAttribute('role','row');const letter=document.createElement('div');letter.className='letter';letter.setAttribute('role','rowheader');letter.textContent=LETTERS[r];row.append(letter);
 for(let j=1;j<=15;j++){const n=r*15+j;const ball=document.createElement('div');ball.className='ball';ball.setAttribute('role','cell');ball.dataset.n=n;ball.textContent=n;row.append(ball);} $('board').append(row);
}
function cancelWork(){openingTransition=false;marqueeMusic?.stop();opening.cancel();presenters.cancel();stopClaimCheck();drawScene=null;cageSound.stop();epoch++;pairActive=false;pauseRequested=false;ash.stop();winnerSound.stop();for(const t of timers)clearTimeout(t);timers.clear();due=0;busy=false;}
function pause(message='Paused — ready when you are'){
  if(autoAdvanceArmed)holdBreakClock();
  running=false;autoAdvanceArmed=false;cancelWork();setPhase(message);render();publish();wake?.release().catch(()=>{});wake=null;
}
function requestPause(){
  if(!owner)return;
  if(!pairActive){pause();return;}
  pauseRequested=true;renderStatus();publish();
}
function delay(seconds,token){return new Promise(resolve=>{const t=setTimeout(()=>{timers.delete(t);if(token===epoch)resolve();},seconds*1000);timers.add(t);});}
async function keepAwake(){try{wake=await navigator.wakeLock?.request('screen');}catch{}}
async function speak(n,token,repeat=false){
  await marqueeMusic?.quiet();
  if(token!==epoch)return;
  // Chris or Laura, by game number; Ash only when that clip is missing.
  const clip=chooseClip(n,{gameNumber:game.number,goal:game.goal,practice:!!game.practice,patterDone:game.patterDone||[],repeat},id=>ash.has(id));
  if(typeof clip==='string'&&clip.startsWith('chris-first:')){game.patterDone=[...(game.patterDone||[]),n];persist();}
  return ash.play(clip).catch(()=>{
    if(token!==epoch)return;
    pause('Paused — caller audio needs attention');
    notice(typeof n==='string'&&n.startsWith('intro:')?'The game announcement did not finish. Retry the announcement before calling.':n==='bingo'?'Winner displayed, but the Bingo announcement could not play. Check the room audio.':typeof n==='string'&&n.startsWith('presenter:')?'The presenter announcement could not play. Check the room audio, then announce the game again.':'The caller could not finish the call. Check the audio output, test the voice, then repeat the last call before continuing.');
  });
}
async function callPair(n,token){pairActive=true;busy=true;renderStatus();setPhase('Calling '+code(n));await speak(n,token);if(token!==epoch)return;
  if(settings.repeatDelay>0){
    setPhase('Repeating '+code(n)+' soon',settings.repeatDelay);await delay(settings.repeatDelay,token);if(token!==epoch)return;
    setPhase('Repeating '+code(n));await speak(n,token,true);if(token!==epoch)return;
  }
  pairActive=false;busy=false;
  game.lastCallFinishedAt=Date.now();
  game.lastCallComplete=true;if(!persist()){game.lastCallComplete=false;pause('Paused — call completion could not be saved');return;}
  if(pauseRequested){pause('Paused — '+code(n)+(settings.repeatDelay===0?' called once':' called twice'));return;}
  renderStatus();
}
function takeNumber(onDraw){
  game.goalLocked=true;let n=game.tie?.started?null:draw(game.called,undefined,game.goal),redraw=false;
  // Tie-break (Rick, Nov 30): tied players clear their cards and every tie-break ball is drawn fresh from all 75, kept apart from the game's calls.
  if(game.tie?.started){const used=game.tie.redraws||[],pool=Array.from({length:75},(_,i)=>i+1).filter(x=>!used.includes(x));if(!pool.length)return null;n=pool[Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*pool.length)];redraw=true;}
  if(n===null)return null;
  const oldTie=game.tie?structuredClone(game.tie):null,oldComplete=game.lastCallComplete;game.lastCallComplete=false;
  if(redraw)game.tie.redraws=[...(game.tie.redraws||[]),n];else game.called.push(n);
  if(game.tie?.started)game.tie.lastBall=n;
  onDraw?.();
  if(!persist()){if(!redraw)game.called.pop();game.lastCallComplete=oldComplete;game.tie=oldTie;pause('Paused — game could not be saved');return null;}
  render();publish();return n;
}
// The final 650ms of the chosen wait is the committed, readable number reveal.
// Before that point Pause cancels the draw without consuming a number.
async function animatedNumber(token,onDraw){
  const start=Date.now(),{revealAt,end,adaptive}=nextDrawTiming(game,settings.nextDelay,start);
  drawScene={start,end,revealAt,dropAt:revealAt-1000,adaptive,number:null,label:''};busy=true;
  setPhase(adaptive?'Time to mark cards — next number in':'Next number in',((adaptive?revealAt:end)-start)/1000);
  await delay((drawScene.revealAt-start)/1000,token);
  if(token!==epoch)return null;
  cageSound.stop();const n=takeNumber(onDraw);if(n===null)return null;
  drawScene.number=n;drawScene.label=code(n);pairActive=true;
  phase='Revealing '+code(n);renderStatus();publish();
  await delay(Math.max(0,(end-Date.now())/1000),token);
  if(token!==epoch)return null;
  drawScene=null;due=0;renderStatus();publish();return n;
}
async function autoLoop(token,resume){
  let first=true;
  while(running&&token===epoch){
    const n=first&&resume?game.called.at(-1):await animatedNumber(token);first=false;
    if(token!==epoch||!running)return;
    if(n===null){pause(noNumbersRemaining()?'All eligible numbers have been called':'Paused');return;}
    await callPair(n,token);if(token!==epoch||!running)return;
    if(noNumbersRemaining()){pause('All eligible numbers have been called');return;}
  }
}
$('start').onclick=async()=>{if($('start').disabled)return;notice('');cancelWork();const token=epoch;if(!await welcomeBeforeGame(token))return;busy=false;game.goalLocked=true;if(!persist())return;if(settings.cageSound)cageSound.unlock();running=true;keepAwake();autoLoop(epoch,game.called.length>0&&!game.lastCallComplete);};
$('pause').onclick=()=>requestPause();
$('testVoice').onclick=async()=>{if($('testVoice').disabled)return;cancelWork();busy=true;renderStatus();const token=epoch;setPhase('Testing voice: B12');await speak(12,token);if(token===epoch)pause('Voice test complete');};
function loadVoices(){
  $('voice').replaceChildren(new Option('Chris and Laura · Ash as backup',ASH_VOICE));
  $('voice').value=ASH_VOICE;
}
for(const id of ['repeatDelay','nextDelay','rate'])$(id).value=settings[id];
['voice','repeatDelay','nextDelay','rate'].forEach(id=>$(id).addEventListener('change',()=>{
  if(id==='voice'){settings.voice=$(id).value;if(settings.voice===ASH_VOICE&&owner)ash.prepare();}
  else if(id==='repeatDelay'){const raw=$(id).value,value=raw.trim()===''?0:Number(raw);settings.repeatDelay=Math.max(0,Math.min(15,Number.isFinite(value)?value:0));$(id).value=settings.repeatDelay;}
  else{const min=id==='nextDelay'?2:.75;const max=id==='nextDelay'?60:1;settings[id]=Math.max(min,Math.min(max,Number($(id).value)||min));$(id).value=settings[id];}
  try{localStorage.setItem(SET,JSON.stringify(settings));}catch{notice('Voice settings could not be saved.');}
  renderStatus();
}));
$('retryAudio').onclick=()=>{if(!$('retryAudio').disabled)ash.prepare();};
$('gameGoal').append(...GOALS.map(g=>new Option(g.name,g.id)));
$('gameGoal').onchange=()=>{
  if($('gameGoal').disabled)return;
  draftGoal=getGoal($('gameGoal').value)?.id||null;draftMode='clear';render();publish();
};
$('cageSound').checked=settings.cageSound===true;
if(gameMusic){
 gameMusic.setLevel(Number.isFinite(settings.musicLevel)?settings.musicLevel:DEFAULT_LEVEL);
 const saveMusic=()=>{try{localStorage.setItem(SET,JSON.stringify(settings));}catch{}};
 // Turning music on needs a click (browsers block sound until then); a saved "on" waits for the first click.
 if(settings.gameMusic===true)document.addEventListener('pointerdown',()=>{if(settings.gameMusic===true&&!gameMusic.enabled)gameMusic.setEnabled(true);},{once:true});
 $('gameMusic').onchange=()=>{settings.gameMusic=$('gameMusic').checked;gameMusic.setEnabled(settings.gameMusic);saveMusic();renderGameMusic();};
 $('gameMusicLevel').oninput=()=>{settings.musicLevel=Number($('gameMusicLevel').value);gameMusic.setLevel(settings.musicLevel);saveMusic();renderGameMusic();};
 renderGameMusic();
}
$('prizePlayers').onchange=()=>{
  if(!owner||running)return;
  const n=Number($('prizePlayers').value);
  if(!validPlayerCount(n)){$('prizePlayersError').textContent='Enter a whole number of players from 1 to '+MAX_PLAYERS+'.';$('prizePlayers').value=settings.prizePlayers;return;}
  $('prizePlayersError').textContent='';settings.prizePlayers=n;
  try{localStorage.setItem(SET,JSON.stringify(settings));}catch{notice('Player count could not be saved.');}
  renderGoal();publish();
};
// Release a card from the phone that registered it today (Geeks Super Bingo Phone).
$('releaseCardForm').onsubmit=async event=>{
  event.preventDefault();if(!owner)return;
  const number=$('releaseCardNumber').value.trim();$('releaseCardButton').disabled=true;$('releaseCardStatus').textContent='Releasing…';
  try{const r=await fetch('/api/play-release',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({card:number}),cache:'no-store',signal:AbortSignal.timeout(8000)});
   const body=await r.json().catch(()=>({}));if(!r.ok)throw Error(body.error||'The card could not be released.');
   $('releaseCardStatus').textContent=body.released?'Card '+body.card+' is released. The player can enter it on another phone.':'Card '+body.card+' was not on any phone today.';$('releaseCardNumber').value='';}
  catch(error){$('releaseCardStatus').textContent=error.name==='TimeoutError'?'No connection. Try again.':error.message;}
  finally{$('releaseCardButton').disabled=false;}
};
$('blackoutPrize').onchange=()=>{
  if(!owner||running)return;
  const raw=$('blackoutPrize').value.trim(),n=raw===''?null:Number(raw);
  if(n!==null&&!validBlackoutPrize(n)){$('blackoutPrizeError').textContent='Enter whole dollars from 0 to 200, or leave empty for the calculated amount.';$('blackoutPrize').value=settings.blackoutPrize??'';return;}
  $('blackoutPrizeError').textContent='';settings.blackoutPrize=n;
  try{localStorage.setItem(SET,JSON.stringify(settings));}catch{notice('Game 10 prize could not be saved.');}
  renderGoal();publish();
};
$('showSuperBingoPrizes').onchange=()=>{
  if(!owner||busy||running)return;
  settings.showSuperBingoPrizes=$('showSuperBingoPrizes').checked;
  try{localStorage.setItem(SET,JSON.stringify(settings));}catch{notice('Prize display preference could not be saved.');}
  renderGoal();publish();
};
$('cageSound').onchange=()=>{
  settings.cageSound=$('cageSound').checked;
  if(settings.cageSound)cageSound.unlock();else cageSound.stop();
  try{localStorage.setItem(SET,JSON.stringify(settings));}catch{notice('Cage sound preference could not be saved.');}
  renderStatus();
};
loadVoices();

function drawStoredCard(element,card,matched,latest=null,missing=[]){
 element.replaceChildren();for(const letter of 'BINGO'){const strong=document.createElement('strong');strong.textContent=letter;element.append(strong);}
 card.cells.forEach((n,i)=>{
  const cell=document.createElement('span');
  const state=matched.includes(i)?'matched':missing.includes(i)?'missing':'waiting';
  cell.className='card-square '+state+(i===latest?' latest-match':'');
  cell.textContent=i===12?'FREE':n;
  const status=state==='matched'?', matched':state==='missing'?', not called':'';
  cell.setAttribute('aria-label',(i===12?'Free center':code(n))+status);
  if(state!=='waiting'){
   const mark=document.createElement('span');
   mark.className='card-square-mark';mark.textContent=state==='matched'?'✓':'×';mark.setAttribute('aria-hidden','true');
   cell.append(mark);
  }
  element.append(cell);
 });
}
function clearRegisteredCheck(){
 claimCheckSound?.cancelResult();
 $('assignedAttendee').textContent='';$('assignedAttendee').hidden=true;
 registeredCard=null;cardReveal=null;renderedCardReveal=null;$('verification').classList.remove('saved-card-result');renderedGoal=undefined;$('registeredCardGrid').hidden=true;$('cardRevealStatus').textContent='';invalidateCheck();renderCardReveal();publish();
}
function setCheckMethod(method){
 clearRegisteredCheck();cardLibrary.resetLookup();cardEntries=[];manualCard.reset();
 const saved=method==='saved';$('checkInstructions').textContent=saved?'Calling is paused. Enter the label on a registered card to check its winning pattern.':'Calling is paused. Match the claimed squares to their positions on the physical card.';$('savedCardCheck').hidden=!saved;$('manualCardCheck').hidden=saved;
 $('useSavedCard').setAttribute('aria-pressed',String(saved));$('useNumberGrid').setAttribute('aria-pressed',String(!saved));
 if(saved){$('verificationResult').textContent='Enter the card number to check the current game’s pattern.';$('lookupCardNumber').focus({preventScroll:true});}
 else renderEntries();renderStatus();
}
function startCardReveal(card,called,result=checkCard(card.cells,called,game.goal)){
 if(!result.pattern.length)return;
 const calledNumbers=new Set(called);
 const squares=[...result.pattern].sort((a,b)=>a-b).map(index=>({index,matched:index===12||calledNumbers.has(card.cells[index])}));
 const now=Date.now();
 // Reveal one pattern square every half second (Rick, Nov 30: faster card check).
 const start=now+500,step=500;
 cardReveal={id:crypto.randomUUID(),card,squares,start,step,endsAt:start+squares.length*step+500,valid:result.valid};
 renderedCardReveal=null;renderCardReveal();publish();
}
function renderCardReveal(){
 const visible=cardReveal&&cardErrors(cardReveal.card?.cells).length===0&&Array.isArray(cardReveal.squares)&&cardReveal.step>0;
 $('publicCardReveal').hidden=!visible;document.body.classList.toggle('show-card-reveal',projection&&!!visible);
 if(!visible)return;
 const {squares,start,step,endsAt,id,card,valid}=cardReveal;
 const now=Date.now();
 const count=Math.max(0,Math.min(squares.length,Math.floor((now-start)/step)));
 const complete=now>=endsAt;
 const key=id+':'+count+':'+complete;
 if(renderedCardReveal!==key){
  renderedCardReveal=key;
  const checked=squares.slice(0,count);
  const matched=checked.filter(square=>square.matched).map(square=>square.index);
  const missing=checked.filter(square=>!square.matched).map(square=>square.index);
  drawStoredCard($('publicCardGrid'),card,matched,complete?null:checked.at(-1)?.index,missing);
  if(!projection&&registeredCard?.number===card.number)drawStoredCard($('registeredCardGrid'),card,matched,complete?null:checked.at(-1)?.index,missing);
  $('publicCardTitle').textContent='Checking card '+card.number;
  $('publicCardProgress').textContent=complete?(valid?'Geeks Super Bingo! Winning pattern matched':'Not a Geeks Super Bingo · We keep playing'):'Do not clear your cards · '+count+' of '+squares.length+' pattern squares checked';
 }
 if(complete&&!valid&&owner&&!projection&&claimCheckSound.active)claimCheckSound.reject(id);
 if(registeredCard)$('cardRevealStatus').textContent=complete?(valid?(checkingPlayer?'Pattern verified. Confirm this player’s claim.':'Pattern verified. Any other bingos? Choose We have a winner, or More than one bingo.'):'Public reveal complete. Red squares show the missing numbers.'):'Checking the pattern on the public screen. Nothing is announced until you choose.';
}
let renderedPlayoff;
function renderPublicPlayoff(){
 const tie=game.tie;
 const visible=projection&&tie?.started&&!game.announced&&!cardReveal;
 $('publicPlayoff').hidden=!visible;
 document.body.classList.toggle('show-playoff',!!visible);
 if(!visible){renderedPlayoff=null;return;}
 const playoffCalls=tie.redraws||[];
 const ball=tie.lastBall??playoffCalls.at(-1);
 const key=JSON.stringify([playoffCalls,tie.players,tie.winner,tie.awaiting]);
 if(renderedPlayoff===key)return;
 renderedPlayoff=key;
 $('publicPlayoffBall').textContent=ball?'Playoff ball '+code(ball):'Waiting for the first playoff ball';
 const list=$('publicPlayoffCards');list.replaceChildren();
 for(const player of tie.players){
  const card=player.claim?.card;
  const entry=document.createElement('article');entry.className='public-playoff-card';
  const title=document.createElement('h3');title.textContent=claimLabel(player);
  const status=document.createElement('p');
  entry.classList.toggle('playoff-match',player.active&&player.match===true);
  entry.classList.toggle('playoff-miss',player.match===false&&!!ball);
  status.textContent=tie.winner===player.id?'Playoff winner':!player.active?'Eliminated':!ball?'Bingo verified':player.match===true?'Match on '+code(ball):player.match===false?'No match on '+code(ball):'Waiting for the host to check';
  entry.append(title,status);
  if(card){
   const grid=document.createElement('div');grid.className='stored-card-grid';
   // Players clear their cards for the tie-break, so only tie-break balls are marked (plus the free centre).
   const matches=card.cells.flatMap((n,index)=>n===0||n===null||playoffCalls.includes(n)?[index]:[]);
   const latest=ball?card.cells.indexOf(ball):-1;
   drawStoredCard(grid,card,matches,latest);
   entry.append(grid);
  }
  list.append(entry);
 }
}
function checkRegisteredPlayoffCards(tie,ball){
 for(const player of tie.players){
  const card=player.claim?.card;
  if(player.active&&card)player.match=card.cells.includes(ball);
 }
}
const cardAssignments=projection?null:setupCardAssignments($,{
 getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)
},()=>owner&&setupOpen&&!running&&!busy);
const cardLibrary=setupCardLibrary({
 canUse:()=>owner&&!projection,
 lookupCard:async number=>{
  if(!game.testCards)return (await cardRequest('?number='+encodeURIComponent(number))).card;
  const card=getTestCard(String(Number(number)));
  const cardCount=game.testCardCount??TEST_CARD_COUNT;
  if(!card||Number(number)>cardCount)throw Error('Enter a test card number from 1 to '+cardCount+'.');
  return card;
 },
 onOpen:()=>{pause('Paused — card library');if(!$('verification').hidden)closeCardCheck();},
 onReset:()=>{clearRegisteredCheck();cardEntries=[];renderStatus();},
 onFound:card=>{
  if($('verification').hidden)return;
  if(game.tie?.players.some(p=>p.id!==checkingPlayer&&p.claim?.card?.number===card.number)){$('verificationResult').textContent='Card '+card.number+' is already assigned to another claim. Check the physical card label.';return;}
  const called=checkingPlayer?game.tie.claimCalled:game.called,result=checkCard(card.cells,called,game.goal);
  // A claim whose card does not win keeps its card number so the caller can see it and remove it.
  if(checkingPlayer&&!result.valid){const cp=game.tie?.players.find(x=>x.id===checkingPlayer);if(cp){cp.failedCard=card.number;persist();}}
  const attendee=!game.testCards&&!game.practice?cardAssignments?.find(card.number):null;
  $('assignedAttendee').hidden=!attendee;
  $('assignedAttendee').textContent=attendee?attendee.name+' · '+(attendee.showFirstName?'First-name announcement approved':'Use card number for public announcements'):'';
  $('patternHelp').textContent='Match the card label to the player’s physical card. Check every claim before announcing a winner.';registeredCard=card;$('verification').classList.add('saved-card-result');$('registeredCardGrid').hidden=false;
  const missing=new Set(result.missing);
  drawStoredCard($('registeredCardGrid'),card,result.pattern.filter(i=>!missing.has(card.cells[i])),null,result.pattern.filter(i=>missing.has(card.cells[i])));
  const el=$('verificationResult');el.className='result '+(result.valid?'good':'bad');
  el.textContent=result.errors.length?result.errors.join(' '):result.valid?'Card '+card.number+' matches '+getGoal(game.goal).name+'. Ask the room for any other bingos, then choose We have a winner or More than one bingo.':'Card '+card.number+' does not have the winning pattern. Closest pattern still needs: '+result.missing.map(code).join(', ')+'.';
  if(result.valid){cardEntries=result.winning.map(i=>i===12?'free space':card.cells[i]);checkedRaw=claimRaw();$('patternConfirmed').checked=true;$('cardConfirmation').hidden=false;}
  startCardReveal(card,called,result);
  renderStatus();$('verification').scrollIntoView({block:'start'});
 }
});
$('useSavedCard').onclick=()=>setCheckMethod('saved');
$('useNumberGrid').onclick=()=>setCheckMethod('manual');
setInterval(()=>{if(owner&&!projection)gameBackup?.schedule();},60000);
setInterval(()=>{
 if(cardReveal){if(projection)renderCardReveal();else renderStatus();}
 },200);

function invalidateCheck(){checkedRaw=null;$('patternConfirmed').checked=false;$('cardConfirmation').hidden=true;$('verificationResult').replaceChildren();$('verificationResult').className='result';}
function openCardCheck(id=null){
  pause('Paused — checking a bingo');clearRegisteredCheck();cardLibrary.resetLookup();checkingPlayer=id;invalidateCheck();
  const p=game.tie?.players.find(p=>p.id===id);
  $('checkTitle').textContent=p?'Check '+p.name+'’s bingo':'Check a bingo';
  $('checkInstructions').textContent=game.testCards?'Calling is paused. Enter a test card number from 1 to '+(game.testCardCount??TEST_CARD_COUNT)+'.':'Calling is paused. Enter the label on a registered card to check its winning pattern.';
  $('closeCheck').textContent=p?'Back to the list':'Close check';$('tieSetup').hidden=!!p;
  if(p){const raw=p.claim?.raw||'';cardEntries=parseCodes(raw).numbers;if(/\bfree\b/i.test(raw))cardEntries.push('free space');p.claim=null;persist();render();publish();}
  $('entryStatus').textContent='';renderEntries();
  $('verification').hidden=false;setCheckMethod('saved');
  claimCheckSound.useCaller(game.practice?'chris':callerForGame(game.number));if(!p)claimCheckSound.start({id:crypto.randomUUID()});
  renderStatus();publish();$('verification').focus({preventScroll:true});$('verification').scrollIntoView({block:'start'});
}
function closeCardCheck(){stopClaimCheck();clearRegisteredCheck();cardLibrary.resetLookup();$('verification').hidden=true;const id=checkingPlayer;checkingPlayer=null;cardEntries=[];invalidateCheck();$('entryStatus').textContent='';renderEntries();render();if(id&&game.tie){$('tiePanel').scrollIntoView({block:'start'});$('check-card-'+id)?.focus();}else $('check').focus();}
$('check').onclick=()=>{if(game.tie){pause('Paused — checking tied cards');$('verification').hidden=true;checkingPlayer=null;render();$('tiePanel').focus();$('tiePanel').scrollIntoView({block:'start'});}else openCardCheck();};
$('closeCheck').onclick=closeCardCheck;
$('removeFailedClaim').onclick=()=>{
 if($('removeFailedClaim').disabled||!game.tie||game.tie.started)return;
 const id=checkingPlayer;closeCardCheck();
 game.tie.players=game.tie.players.filter(p=>p.id!==id);persist();render();publish();
 ($('startTie').disabled?$('addPlayer'):$('startTie')).focus();
};
$('rejectClaim').onclick=async()=>{
 if($('rejectClaim').disabled)return;
 const token=epoch;busy=true;renderStatus();
 const finished=await claimCheckSound.reject(cardReveal?.id||crypto.randomUUID());
 if(token!==epoch)return;
 busy=false;closeCardCheck();
 if(finished&&!$('start').disabled)$('start').click();
};
function claimRaw(){return cardEntries.join(', ');}
const manualCard=new ManualCardCheck($('manualCardGrid'),$('manualCalledNumbers'),()=>{
 cardEntries=manualCard.cells.filter(n=>n!==null);invalidateCheck();renderEntries();renderStatus();
});
function renderEntries(){
 if(registeredCard)return;
 const called=checkingPlayer?game.tie.claimCalled:game.called,result=manualCard.render(called,game.goal,owner);
 const entered=manualCard.cells.filter(n=>n!==null),matched=entered.filter(n=>called.includes(n)).length;
 $('entrySummary').textContent=entered.length?matched+' called · '+(entered.length-matched)+' not called · Center is free':'Enter the claimed squares in their physical positions.';
 checkedRaw=null;
 const el=$('verificationResult');el.className='result '+(result.valid?'good':entered.length?'bad':'');
 el.textContent=result.errors.length?result.errors.join(' '):result.valid?'The called numbers form '+getGoal(game.goal).name+'. Confirm that these positions match the physical card.':result.missing.length?'Not called: '+result.missing.map(code).join(', ')+'.':entered.length?'These called numbers do not yet form '+getGoal(game.goal).name+'. Check the outlined positions.':'Waiting for the claimed pattern.';
 if(result.valid)checkedRaw=claimRaw();
 $('cardConfirmation').hidden=!result.valid||!!game.announced;
}
$('patternConfirmed').onchange=renderStatus;
$('confirmCard').onclick=()=>{
  const p=game.tie?.players.find(p=>p.id===checkingPlayer);
  if(!p||$('confirmCard').disabled||checkedRaw!==claimRaw()||!verify(checkedRaw,game.tie.claimCalled).valid||!(registeredCard?checkCard(registeredCard.cells,game.tie.claimCalled,game.goal):manualCard.check(game.tie.claimCalled,game.goal)).valid)return;
  p.claim={raw:checkedRaw,pattern:true,goal:game.goal,...(registeredCard?{card:registeredCard}:{cells:[...manualCard.cells]})};persist();publish();closeCardCheck();
};
$('tieSetup').onclick=()=>{
  pause('Paused — multiple bingos');stopClaimCheck();
  // Keep a card that was already checked and valid as the first claim.
  const kept=registeredCard&&checkedRaw!==null&&checkedRaw===claimRaw()&&checkCard(registeredCard.cells,game.called,game.goal).valid?{raw:checkedRaw,pattern:true,goal:game.goal,card:registeredCard}:null;
  clearRegisteredCheck();cardLibrary.resetLookup();
  if(!game.tie){game.tie=createTie(game.called);if(kept)game.tie.players[0].claim=kept;game.tie.message='Check each card, one at a time.';}
  checkingPlayer=null;invalidateCheck();persist();$('verification').hidden=true;render();publish();$('tiePanel').focus();$('tiePanel').scrollIntoView({block:'start'});
  sayLine('multiple-bingos');
};
$('addPlayer').onclick=()=>{if($('addPlayer').disabled)return;const p=tiePlayer(game.tie.nextId++);game.tie.players.push(p);persist();render();publish();$('check-card-'+p.id)?.focus();};
$('startTie').onclick=async()=>{if($('startTie').disabled)return;game.tie.started=true;game.tie.message='Tie-break! Call the first tie-break number.';persist();render();publish();$('tieDraw').focus();await sayLine('tie-break');};
$('tieDraw').onclick=async()=>{
  if($('tieDraw').disabled)return;cancelWork();const token=epoch;
  if(settings.cageSound)cageSound.unlock();
  const n=await animatedNumber(token,()=>{
    for(const player of game.tie.players)player.match=null;
    checkRegisteredPlayoffCards(game.tie,game.tie.lastBall??game.called.at(-1));
    game.tie.awaiting=true;game.tie.message='Check every remaining card for the latest call.';
  });if(token!==epoch||n===null)return;
  await callPair(n,token);if(token===epoch)pause('Paused — check every tied card');
};
$('applyRound').onclick=()=>{
  if($('applyRound').disabled)return;const t=game.tie,result=tieResult(t.players);if(result.status==='pending')return;
  t.awaiting=false;t.winner=result.winner;t.players.forEach(p=>p.active=result.survivors.includes(p.id));
  t.message=result.winner?claimLabel(t.players.find(p=>p.id===result.winner))+' wins the tie-break. Confirm the card before awarding the prize.':
    result.status==='none'?'Nobody matches. All '+result.survivors.length+' remaining players stay tied. Call another number.':result.survivors.length+' players matched and remain tied. Call another number.';
  persist();render();publish();(t.winner?$('endTie'):$('tieDraw')).focus();
};
$('endTie').onclick=()=>{pause();clearRegisteredCheck();game.tie=null;checkingPlayer=null;invalidateCheck();$('verification').hidden=true;persist();render();publish();$('check').focus();};
function renderNextGame(){
  $('nextGamePanel').hidden=!setupOpen;
  // While the next game is set up, hide the empty board so this panel sits under the controls.
  document.body.classList.toggle('setup-open',!projection&&setupOpen);
  const pending=!!game.introId&&!game.prepared;
  const program=activeProgram(game.program),planned=nextProgramRound(game),complete=!!program&&!planned;
  const canManage=owner&&!autoAdvanceArmed&&!running&&!busy&&(!game.tie||game.announced)&&$('verification').hidden;
  $('planProgram').disabled=!canManage;$('reviewProgram').disabled=!canManage;
  $('planProgram').textContent=program?'Review program':'Plan ten games';
  $('useProgram').hidden=!!program||!savedProgram;$('useProgram').disabled=!canManage||pending;
  $('leaveProgram').hidden=!program;$('leaveProgram').disabled=!canManage;
  $('leaveProgram').textContent=complete?'Finish program':'End program';
  $('programStatus').textContent=program?(complete?'All ten games are complete. Finish the program when you are ready.':'After each winner and payout break, the next game clears, announces and starts automatically.'):(savedProgram?'Ten-game program saved on this laptop. Use it to load each game automatically.':'Optional: plan all ten games before the event.');
  $('manualGameSetup').hidden=!!program;$('plannedGame').hidden=!program;
  $('plannedGameTitle').textContent=planned?'Game '+planned.number+' of '+PROGRAM_LENGTH+' · '+getGoal(planned.goal).name:'Ten-game program complete';
  $('plannedGameCards').textContent=planned?'Clear cards for this game.':'';
  // Testing (Rick, Nov 30): pick which program game comes next.
  if(document.activeElement!==$('jumpToGame')&&planned)$('jumpToGame').value=String(planned.number);
  // Only between games: after a winner (payout break included) until the next announcement starts.
  $('jumpToGame').disabled=!owner||running||busy||pending||!program||(!!game.tie&&!game.announced)||!$('verification').hidden;
  $('announceNextSection').hidden=complete;$('announceNextTitle').textContent=needsWelcome(game)?'3. Welcome everyone':'Announce the next game';
  $('nextGameNumber').value=draftNumber;
  $('nextGameNumber').disabled=!owner||busy||pending||!!program;
  $('nextGameNumber').setAttribute('aria-invalid',String(!validGameNumber(draftNumber)));
  $('gameNumberHelp').textContent=validGameNumber(draftNumber)?'Use the next number after a break, or set to 1 for a new session.':'Enter a whole game number from 1 to 999.';
  $('nextGameTitle').textContent=needsWelcome(game)?'2. Prepare Game 1':complete?'Ten-game program complete':game.announced?'Winner announced — next game':pending?'Prepare the room':game.called.length?'Next game':'Set up a game';
  $('cancelNextGame').hidden=!!game.announced||pending||!game.prepared;
  $('cancelNextGame').disabled=busy||!owner;
  draftMode='clear';
  const id=pending?game.introId:roundIntro(draftGoal,draftMode);
  $('introPreview').textContent=ROUND_INTROS[id]||'Choose a format to preview the announcement.';
  $('announceNextGame').disabled=!owner||busy||autoAdvanceArmed||complete||!validGameNumber(draftNumber)||!ROUND_INTROS[id]||(settings.voice===ASH_VOICE&&!ash.ready);
  $('welcomeHint').hidden=Number(draftNumber)!==1||game.welcomeDone===true||game.practice===true;
  $('announceNextGame').textContent=busy&&opening.active?'Welcoming everyone…':!busy&&!$('welcomeHint').hidden?'Welcome + announce Game 1':busy&&pending?'Announcing…':pending?'Retry game announcement':planned?'Announce game '+planned.number+' of '+PROGRAM_LENGTH:'Announce next game';
  $('nextGameStatus').textContent=busy?'Listen to the announcement. Calling stays paused.':pending?'Finish the announcement before calling. The selected board is already prepared.':complete?'The final winner has been announced. Calling remains paused.':program?'The next game is configured. After a winner, the payout controls manage its automatic start.':game.announced?'Winner announced. Prepare the next game below.':'Pick the format, set the cards, then announce it to the room.';
}
$('jumpToGame').onchange=()=>{
  const program=activeProgram(game.program),n=Number($('jumpToGame').value);
  if(!owner||running||busy||!program||!Number.isInteger(n)||n<1||n>PROGRAM_LENGTH||(game.introId&&!game.prepared))return;
  // nextProgramRound() loads index+1, so index n-2 makes Game n the next game.
  const previous=game.program;game.program={...program,index:n-2};
  if(!persist()){game.program=previous;render();return;}
  loadProgramDraft();render();publish();
};
function loadProgramDraft(){
 const program=activeProgram(game.program);if(!program)return;
 const planned=nextProgramRound(game);draftGoal=planned?.goal||null;draftMode=planned?.mode||'clear';draftNumber=String(planned?.number||PROGRAM_LENGTH);
}
function openProgram(){
 if(!owner||autoAdvanceArmed||running||busy||(game.tie&&!game.announced)||!$('verification').hidden)return;
 const program=activeProgram(game.program),rows=program?.rounds||savedProgram||SUGGESTED_PROGRAM;
 $('programTitle').textContent=program?'Review ten-game program':'Plan ten games';
 $('programHelp').textContent=program?'This event uses the saved lineup below. End the program before changing its plan. The current board will stay.':'Review the lineup, then save it. The suggested plan clears cards before every game, including Blackout.';
 $('programError').textContent='';$('programRows').replaceChildren();
 rows.forEach((row,index)=>{
  const line=document.createElement('div');line.className='program-row';
  const name=document.createElement('strong');name.textContent='Game '+(index+1);line.append(name);
  const pattern=document.createElement('select');pattern.id='programGoal'+index;pattern.required=true;pattern.disabled=!!program;
  pattern.append(new Option('Choose a pattern…',''),...GOALS.map(g=>new Option(g.name,g.id)));pattern.value=row.goal;
  const field=document.createElement('div'),label=document.createElement('label');
  label.htmlFor=pattern.id;label.textContent='Game '+(index+1)+' pattern';field.append(label,pattern);line.append(field);
  $('programRows').append(line);
 });
 $('suggestedProgram').hidden=!!program;
 $('saveProgram').hidden=!!program;$('endProgramFromReview').hidden=!program;$('programDialog').showModal();
}
$('planProgram').onclick=openProgram;$('reviewProgram').onclick=openProgram;$('closeProgram').onclick=()=>$('programDialog').close();
$('suggestedProgram').onclick=()=>{
 if(!owner||activeProgram(game.program))return;
 SUGGESTED_PROGRAM.forEach((row,i)=>{$('programGoal'+i).value=row.goal;});
 $('programError').textContent='Suggested lineup loaded. Save to keep these choices, or Close to leave your saved plan unchanged.';
 $('programGoal0').focus();
};
$('programForm').onsubmit=event=>{
 event.preventDefault();if(!owner||activeProgram(game.program))return;
 const rounds=programRounds(Array.from({length:PROGRAM_LENGTH},(_,i)=>({goal:$('programGoal'+i).value,mode:'clear'})));
 if(!rounds){$('programError').textContent='Choose all ten patterns. Every game starts with cleared cards.';return;}
 try{localStorage.setItem(PROGRAM,JSON.stringify(rounds));savedProgram=rounds;}catch{$('programError').textContent='The program could not be saved. Check this browser’s storage before starting.';return;}
 $('programDialog').close();renderStatus();notice('Ten-game program saved on this laptop. Choose Use saved ten-game program in the next-game setup to begin.');
 if(setupOpen)$('useProgram').focus();else $('reviewProgram').focus();
};
$('useProgram').onclick=()=>{
 if($('useProgram').disabled||!setupOpen||game.introId||activeProgram(game.program)||!savedProgram)return;
 const previous=game.program;game.program={id:crypto.randomUUID(),index:-1,rounds:structuredClone(savedProgram)};
 if(!persist()){game.program=previous;return;}notice('');loadProgramDraft();render();publish();$('announceNextGame').focus();
};
function askEndProgram(){
 if(!owner||running||busy||(game.tie&&!game.announced)||!$('verification').hidden)return;
 if(!activeProgram(game.program))return;
 if(game.announced&&!nextProgramRound(game)){endProgram();return;}
 $('programDialog').close();$('endProgramDialog').showModal();
}
function endProgram(){
 autoAdvanceArmed=false;
 const previous=game;
 game={...game,program:null,payoutEndsAt:null};
 if(!persist()){game=previous;return;}
 $('programDialog').close();$('endProgramDialog').close();draftGoal=game.introId?game.goal:null;draftMode=game.introId?game.cardMode:'clear';draftNumber=game.introId?String(game.number):nextGameNumber();
 notice('Program ended. The board and called numbers are unchanged. Your ten-game plan is still saved.');render();publish();(setupOpen?$('gameGoal'):$('start')).focus();
}
$('leaveProgram').onclick=askEndProgram;$('endProgramFromReview').onclick=askEndProgram;$('cancelEndProgram').onclick=()=>$('endProgramDialog').close();$('confirmEndProgram').onclick=()=>{if(owner&&!running&&!busy&&(!game.tie||game.announced)&&$('verification').hidden)endProgram();};
$('nextGameNumber').oninput=()=>{if($('nextGameNumber').disabled)return;draftNumber=$('nextGameNumber').value;render();publish();};
function focusNextGame(){
 if(game.announced&&game.payoutEndsAt){$('payoutBreak').focus({preventScroll:true});window.scrollTo(0,0);return;}
 if(needsWelcome(game)&&!$('marqueeMusic').hidden){$('showOpeningMarquee').focus({preventScroll:true});window.scrollTo(0,0);return;}
 $('nextGamePanel').focus({preventScroll:true});$('nextGamePanel').scrollIntoView({block:'start'});
}
$('newSession').onclick=()=>{
 if($('newSession').disabled)return;
 pause();$('newSessionError').hidden=true;$('newSessionDialog').showModal();
};
$('cancelNewSession').onclick=()=>$('newSessionDialog').close();
$('confirmNewSession').onclick=()=>{
 if(!owner||running||busy||autoAdvanceBusy)return;
 const previous=game;
 const rounds=activeProgram(game.program)?.rounds||savedProgram||SUGGESTED_PROGRAM;
 game={number:1,called:[],tie:null,goal:null,goalLocked:false,prepared:false,announced:false,cardMode:'clear',program:{id:crypto.randomUUID(),index:-1,rounds:structuredClone(rounds)}};
 if(!persist()){
  game=previous;render();$('newSessionError').textContent='The new session could not be saved. Your current board has been kept. Check browser storage and try again.';$('newSessionError').hidden=false;return;
 }
 cancelWork();running=false;autoAdvanceArmed=false;announcement=null;showAnnouncement(null);
 setupOpen=true;draftGoal=null;draftMode='clear';draftNumber='1';loadProgramDraft();
 checkingPlayer=null;cardEntries=[];clearRegisteredCheck();cardLibrary.resetLookup();renderEntries();$('verification').hidden=true;
 gameBackup?.save(true);
 $('newSessionDialog').close();notice('');phase='New session — board cleared';render();publish();focusNextGame();
};
function renderBackup(){
  if(!gameBackup)return;
  const time=gameBackup.savedAt?new Date(gameBackup.savedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'';
  $('backupStatus').textContent={saved:'Backed up to the cloud at '+time+'.',offline:'Cloud backup is waiting for internet. The game is still saved on this laptop.',blocked:'Another laptop is now the backed-up caller, so this laptop is not backing up. Start a new session here to make this laptop the backed-up caller.',idle:'Cloud backup starts with the next saved change.'}[gameBackup.state]||'';
  $('restoreBackup').disabled=!owner||running||busy||autoAdvanceBusy;
}
// Take over on a second laptop: show what the backup holds, then replace this laptop's game with it.
let pendingBackup=null;
$('restoreBackup').onclick=async()=>{
  if($('restoreBackup').disabled)return;
  pause('Paused — restoring from backup');pendingBackup=null;
  $('restoreMessage').textContent='Looking for the backup…';$('confirmRestore').disabled=true;$('restoreDialog').showModal();
  try{
    const backup=await gameBackup.latest();
    if(!backup){$('restoreMessage').textContent='There is no backup yet. A backup is made automatically while the caller laptop runs BINGO with internet.';return;}
    const info=backup.data?.summary||{},saved=new Date(backup.savedAt);
    $('restoreMessage').textContent='Backup saved '+saved.toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})+': Game '+(info.game??'?')+(info.goal?' · '+info.goal:'')+' · '+(info.calls??0)+' numbers called'+(info.winner?' · winner announced':'')+'. This replaces the game on this laptop and comes back paused.';
    pendingBackup=backup;$('confirmRestore').disabled=false;$('confirmRestore').focus();
  }catch(error){$('restoreMessage').textContent=error.message;}
};
$('cancelRestore').onclick=()=>{pendingBackup=null;$('restoreDialog').close();};
$('confirmRestore').onclick=async()=>{
  if(!pendingBackup||!owner||running||busy)return;
  $('confirmRestore').disabled=true;$('restoreMessage').textContent='Restoring…';
  await gameBackup.restore(pendingBackup);
  location.reload();
};
$('newGame').onclick=()=>{if($('newGame').disabled)return;pause();setupOpen=true;draftGoal=null;draftMode='clear';draftNumber=nextGameNumber();loadProgramDraft();render();publish();focusNextGame();};
$('cancelNextGame').onclick=()=>{if($('cancelNextGame').disabled)return;setupOpen=false;draftGoal=null;draftMode='clear';render();publish();$('start').focus();};
$('cancelReset').onclick=()=>{$('resetDialog').close();$('announceNextGame').focus();};
$('confirmReset').onclick=()=>{$('resetDialog').close();prepareNextGame();};
$('announceNextGame').onclick=()=>{
  if($('announceNextGame').disabled)return;
  if(!game.introId&&!game.announced&&game.called.length){$('resetMessage').textContent='All squares will be reset. This clears the '+game.called.length+' called numbers and any tie-break. The caller will announce '+getGoal(draftGoal).name+' and ask players to clear their cards.';$('resetDialog').showModal();return;}
  if(game.announced&&game.program){advanceAfterPayout(true);return;}
  prepareNextGame().catch(()=>{
    pause('Opening paused — please retry');
    openingNotice('The opening could not start. Reopen the public display and retry. Your game remains paused.');
    $('openingTransitionStatus').scrollIntoView({block:'nearest'});
  });
};
async function welcomeBeforeGame(token){
 const required=needsWelcome(game);
 openingTransition=required;
 try{
  if(required){
   openingNotice('Connecting to the public display…');
   const connected=await confirmPublicDisplay();
   if(token!==epoch||!owner)return false;
   if(!connected){
    busy=false;
    openingNotice('The public display is not responding. Close that display window, choose Show marquee + play music to reopen it, then retry the welcome.');
    render();publish();$('openingTransitionStatus').focus({preventScroll:true});$('openingTransitionStatus').scrollIntoView({block:'nearest'});return false;
   }
   openingNotice('Starting Laura and Chris…');
  }
  await marqueeMusic?.quiet();
  if(token!==epoch||!owner)return false;
  if(!required)return true;
  busy=true;setPhase('Laura and Chris welcome everyone');
  const complete=await opening.play();
  if(token!==epoch||!owner)return false;
  if(!complete){busy=false;openingNotice('Welcome paused. Select Welcome + announce Game 1 to try again.');setPhase('Welcome paused — start again when ready');return false;}
  game.welcomeDone=true;
  if(!persist()){game.welcomeDone=false;pause('Paused — welcome completion could not be saved');openingNotice('The welcome finished, but this browser could not save it. Calling stays paused.');return false;}
  openingNotice('');return true;
 }finally{if(token===epoch)openingTransition=false;}
}
async function prepareNextGame({autoStart=false}={}){
  clearRegisteredCheck();
  if(!owner||busy||!setupOpen)return;
  const pending=!!game.introId&&!game.prepared;
  if(!pending){
    if(!validGameNumber(draftNumber)||!getGoal(draftGoal))return;
    const previous=game;
    game={welcomeDone:previous.welcomeDone===true,presenterDone:previous.presenterDone||[],patterDone:previous.patterDone||[],number:Number(draftNumber),lastCallComplete:false,called:[],tie:null,announced:false,goal:draftGoal,goalLocked:false,prepared:false,introId:roundIntro(draftGoal,draftMode),cardMode:draftMode,program:activeProgram(previous.program)?{...activeProgram(previous.program),index:nextProgramRound(previous).index}:null};
    // Real games always check the registered real cards (the generated-card option was removed in v67).
    game.testCards=false;
    if(!persist()){game=previous;render();return;}
    announcement=null;checkingPlayer=null;cardEntries=[];invalidateCheck();renderEntries();$('verification').hidden=true;
  }
  notice('');cancelWork();running=false;busy=true;const token=epoch;
  hideGoal=game.number===1&&!game.practice;publish();
  if(!await welcomeBeforeGame(token))return;
  // Presenter moments: Chris reads the rules before Game 1, Laura takes over before Game 4, Chris returns before Game 7, finale hand-off before Game 10.
  const cue=game.practice?null:game.number===1?'rules':game.number===4?'takeover':game.number===7?'return':game.number===10&&game.goal==='blackout'?'finale':null;
  if(cue&&!game.presenterDone?.includes(cue)){
   await playVoiceCue(cue,token);
   if(token!==epoch)return;
   game.presenterDone=[...(game.presenterDone||[]),cue];if(!persist()){pause('Paused — presenter progress could not be saved');return;}
  }
  hideGoal=false;setPhase('Announcing the next game');render();publish();
  await speak('intro:'+game.introId,token);
  if(token!==epoch)return;
  busy=false;game.prepared=true;const intro=game.introId;game.introId=null;
  if(!persist()){game.prepared=false;game.introId=intro;render();publish();return;}
  setupOpen=false;setPhase('Ready — start calling when the room is ready');render();publish();$('start').focus();$('controlStrip').scrollIntoView({block:'center'});
  if(autoStart&&token===epoch&&!document.hidden)$('start').onclick();
}
$('announceWinner').onclick=async()=>{
  if($('announceWinner').disabled)return;
  notice('');
  pause('Winner announced — calling paused');game.announced=true;game.winnerAt=Date.now();
  const program=activeProgram(game.program);
  const nextRound=nextProgramRound(game);
  const finale=!game.practice&&game.goal==='blackout'&&(program?!nextRound:game.number===PROGRAM_LENGTH);
  game.payoutEndsAt=!game.practice&&program&&nextRound?Date.now()+PAYOUT_BREAK_MS:null;game.payoutHeldMs=null;
  // Save the verified winning card so a caller reload keeps it on the public screen.
  game.winnerCard=announcedWinnerCard({game,cardReveal,registeredCard});
  if(!persist()){game.announced=false;game.payoutEndsAt=null;game.winnerCard=null;renderStatus();return;}
  autoAdvanceArmed=!!game.payoutEndsAt;
  if(autoAdvanceArmed)keepAwake();
  winnerSound.unlock(ash.context);
  const tieWinner=game.tie?(game.tie.players.find(p=>p.id===game.tie.winner)||(game.tie.players.length===1?game.tie.players[0]:null)):null;
  const winner=tieWinner?claimLabel(tieWinner):null;
  announcement={id:crypto.randomUUID(),expires:Date.now()+WINNER_DISPLAY_MS,finale,label:finale?(winner?'BLACKOUT! '+winner+' wins!':'BLACKOUT! We have a winner!'):(winner?winner+' wins!':'SUPER BINGO! We have a winner!')};
  setupOpen=true;draftGoal=null;draftMode='clear';draftNumber=nextGameNumber();loadProgramDraft();$('verification').hidden=true;
  const token=epoch;busy=true;$('cardConfirmation').hidden=true;render();publish();focusNextGame();
  await speak('bingo',token);
  if(token!==epoch)return;
  const celebrationSeconds=gameMusic?.enabled?0:winnerSound.play(finale); // Bed 5 / the ending track is the fanfare when music is on
  if(celebrationSeconds)await delay(celebrationSeconds,token);
  if(token===epoch){busy=false;renderStatus();publish();if(game.payoutEndsAt){$('endPayoutBreak').focus({preventScroll:true});window.scrollTo(0,0);}else focusNextGame();}
};
async function playPresenter(cue,token){
  const connected=await confirmPublicDisplay();
  if(token!==epoch||!owner)return false;
  if(!connected){notice('Public display unavailable. Continuing without the presenter video.');return false;}
  return presenters.play(cue);
}
// Voice-only presenter moments (no avatar video yet): each clip in the caller's voice, in order.
async function playVoiceCue(cue,token){
  for(const id of VOICE_CUES[cue]){
    if(!ash.has('presenter:'+id))continue;
    setPhase(id.endsWith('laura')?'Laura is speaking':'Chris is speaking');
    if(cue==='rules'){rulesCue={at:Date.now(),ms:Math.round((ash.buffers.get('presenter:'+id)?.duration||78)*1000)};publish();}
    await speak('presenter:'+id,token);
    if(rulesCue){rulesCue=null;publish();}
    if(token!==epoch)return false;
  }
  return true;
}
async function remindSnacks(){
  if(!owner||projection||busy||document.hidden||!game.announced||!game.winnerAt||Date.now()<game.winnerAt+WINNER_DISPLAY_MS)return;
  const closing=!game.practice&&game.goal==='blackout'&&(activeProgram(game.program)?!nextProgramRound(game):game.number===PROGRAM_LENGTH)&&!game.presenterDone?.includes('closing');
  if(!closing)return;
  game.presenterDone=[...(game.presenterDone||[]),'closing'];if(!persist())return;
  const token=epoch;busy=true;renderStatus();publish();
  await playPresenter('closing',token);
  if(token!==epoch)return;
  busy=false;renderStatus();publish();
  if(game.payoutEndsAt){$('endPayoutBreak').focus({preventScroll:true});window.scrollTo(0,0);}
}
async function advanceAfterPayout(early=false){
  if(!owner||busy&&!presenters.active||autoAdvanceBusy||!game.announced||!nextProgramRound(game))return;
  if(!early&&(!autoAdvanceArmed||!Number.isFinite(game.payoutEndsAt)||game.payoutEndsAt>Date.now()))return;
  if(document.hidden){pause('Automatic start held — return to the caller');return;}
  if(!ash.ready){pause('Automatic start held — caller audio needs attention');return;}
  if(presenters.active){presenters.cancel();busy=false;}
  autoAdvanceBusy=true;autoAdvanceArmed=false;
  try{
    const previous=game.payoutEndsAt,previousHeld=game.payoutHeldMs;
    game.payoutEndsAt=null;game.payoutHeldMs=null;
    if(!persist()){game.payoutEndsAt=previous;game.payoutHeldMs=previousHeld;renderStatus();return;}
    announcement=null;showAnnouncement(null);
    setupOpen=true;loadProgramDraft();render();publish();
    await prepareNextGame({autoStart:true});
  }finally{autoAdvanceBusy=false;}
}
$('endPayoutBreak').onclick=()=>{
  if($('endPayoutBreak').disabled||$('payoutBreak').hidden)return;
  advanceAfterPayout(true);
};
// While the automatic start is held, the break clock stands still; Resume continues from the time left.
function holdBreakClock(){if(game.announced&&Number.isFinite(game.payoutEndsAt)&&!Number.isFinite(game.payoutHeldMs)){game.payoutHeldMs=Math.max(0,game.payoutEndsAt-Date.now());persist();}}
function resumeBreakClock(){if(Number.isFinite(game.payoutHeldMs)){game.payoutEndsAt=Date.now()+game.payoutHeldMs;game.payoutHeldMs=null;persist();}}
$('holdPayoutBreak').onclick=()=>{
  if($('holdPayoutBreak').disabled||$('payoutBreak').hidden)return;
  if(autoAdvanceArmed)holdBreakClock();else resumeBreakClock();
  autoAdvanceArmed=!autoAdvanceArmed;
  if(autoAdvanceArmed)keepAwake();
  renderStatus();publish();
};
function showAnnouncement(value){winnerCelebration.show(value);}
function openPublicDisplay(){const url=new URL(location.href);url.searchParams.set('view','projection');const w=window.open(url.toString(),'bingo-projection','popup,width=1280,height=800');if(!w)notice('Allow pop-ups for BINGO, then open projection again.');return w;}
$('project').onclick=openPublicDisplay;
$('showOpeningMarquee').onclick=()=>{if(!owner||busy||running)return;if(!openPublicDisplay())return;notice('');openingNotice('');marqueeMusic?.start();publish();};
$('welcomeProjection').onclick=openPublicDisplay;
$('retryWelcome').onclick=async()=>{const id=opening.state?.id;if(!await confirmPublicDisplay()){notice('Reopen the public display before retrying the welcome.');return;}if(opening.state?.id!==id)return;notice('');opening.part(0);};
$('prepareOpeningGame').onclick=()=>{$('nextGamePanel').focus({preventScroll:true});$('nextGamePanel').scrollIntoView({block:'start'});};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{$('projectionStatus').textContent='Use your browser’s full-screen command.';}};
try{channel=new BroadcastChannel('hilltop-bingo-board');}catch{}
if(projection){
 document.body.classList.add('projection');
 channel?.addEventListener('message',event=>{
  if(event.data.type==='projection-check'&&typeof event.data.id==='string')channel.postMessage({type:'projection-confirmed',id:event.data.id});
 });
 channel?.addEventListener('message',event=>{if(event.data.type!=='state'||!validGame(event.data.game))return;game={...event.data.game,number:gameNumber(event.data.game.number),tie:restoreTie(event.data.game.tie,event.data.game.called)};running=event.data.running;busy=event.data.busy;phase=event.data.phase;settings.showSuperBingoPrizes=event.data.showSuperBingoPrizes===true;settings.prizePlayers=validPlayerCount(event.data.prizePlayers)?event.data.prizePlayers:DEFAULT_PLAYERS;settings.blackoutPrize=validBlackoutPrize(event.data.blackoutPrize)?event.data.blackoutPrize:null;hideGoal=event.data.hideGoal===true;rulesCue=event.data.rulesCue||null;setupOpen=!!event.data.setupOpen;draftGoal=getGoal(event.data.draftGoal)?.id||null;draftMode='clear';autoAdvanceArmed=event.data.autoAdvanceArmed===true;draftNumber=String(event.data.draftNumber??game.number);due=Number(event.data.due)||0;drawScene=event.data.drawScene||null;cardReveal=event.data.cardReveal||null;opening.sync(event.data.welcome);presenters.sync(event.data.presenter);pauseRequested=!!event.data.pauseRequested;announcement=event.data.announcement||null;latestSeen=Date.now();projectionConnected=true;channel?.postMessage({type:'projection-ready'});render();$('projectionStatus').textContent=game.tie?'Tie-break — only tied players continue':running?'Game in progress':game.called.length?'Calling paused':'Ready for the first call';});
 channel?.postMessage({type:'request'});
 channel?.postMessage({type:'projection-ready'});
 setInterval(()=>channel?.postMessage({type:'projection-ready'}),1000);
 window.addEventListener('storage',event=>{if(event.key!==KEY)return;const g=savedRead(KEY);if(validGame(g)){game={...g,number:gameNumber(g.number),tie:restoreTie(g.tie,g.called)};if(!channel){setupOpen=!!game.announced||!game.prepared;draftGoal=game.introId?game.goal:null;draftNumber=String(game.number);loadProgramDraft();}render();}});
 setInterval(()=>{renderPayoutBreak();renderCage();if(Date.now()-latestSeen>6500){opening.sync(null);presenters.sync(null);running=false;due=0;drawScene=null;renderCage();$('projectionStatus').textContent='Caller connection unavailable — check the operator window';$('gameStatus').textContent='Connection unavailable';}else if(!projectionConnected)$('projectionStatus').textContent='Waiting for the caller';},1000);
}else{
 channel?.addEventListener('message',event=>{if(event.data.type==='projection-confirmed'&&displayChecks.has(event.data.id)){publicDisplaySeen=Date.now();displayChecks.get(event.data.id)();}if(event.data.type==='projection-ready'){publicDisplaySeen=Date.now();if(owner)renderStatus();}if(event.data.type==='request'&&owner)publish();});
 if(navigator.locks){navigator.locks.request('hilltop-bingo-operator',{ifAvailable:true},lock=>{
   if(!lock){notice('Another BINGO operator window is already open. Use that window, or close it and reload this one.');render();return;}
   owner=true;if(game.tie?.awaiting)checkRegisteredPlayoffCards(game.tie,game.tie.lastBall??game.called.at(-1));if(settings.voice===ASH_VOICE)ash.prepare();if(game.called.length&&!game.announced&&game.prepared)notice(game.lastCallComplete?'Your saved game is restored and paused. Resume draws the next number.':'Your saved game is restored and paused. Resume repeats the last call before drawing a new number.');render();publish();if(setupOpen)focusNextGame();
   return new Promise(()=>{});
 });}else{notice('This browser cannot safely lock the caller controls. Use an up-to-date Chrome, Edge, or Safari browser.');}
 setInterval(()=>{if(owner){void checkWelcomeConnection();advanceAfterPayout();remindSnacks();renderStatus();publish();}},1000);
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&owner){requestPause();}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!presenters.active&&(running||(busy&&!openingTransition)||autoAdvanceArmed))pause('Paused — operator window was hidden');});
 window.addEventListener('pagehide',()=>{marqueeMusic?.stop(0);gameMusic?.stopNow();pause();});
}
render();

setupOffline({projection,onAccessLost:()=>pause("Paused — community access needs renewal")});