// Cloud backup of this caller's saved BINGO data (game, program, settings, card assignments),
// so a second laptop can take over if this one fails. Calling never waits for it.
const PREFIX='hilltop-bingo-',DEVICE=PREFIX+'device',BASE=PREFIX+'backup-base';
const LOCAL_ONLY=new Set([DEVICE,BASE]);
const read=key=>{try{return localStorage.getItem(key);}catch{return null;}};
const write=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
function deviceId(){let id=read(DEVICE);if(!id){id=crypto.randomUUID();write(DEVICE,id);}return id;}
function savedKeys(){
  const keys={};
  try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key.startsWith(PREFIX)&&!LOCAL_ONLY.has(key))keys[key]=localStorage.getItem(key);}}catch{}
  return keys;
}
export class GameBackup{
  constructor({summary,onChange=()=>{}}){
    Object.assign(this,{summary,onChange,state:'idle',savedAt:null,timer:null,saving:false,again:false});
  }
  // Back up shortly after a change; several quick changes become one upload.
  schedule(delay=1500){clearTimeout(this.timer);this.timer=setTimeout(()=>this.save(),delay);}
  async save(takeOver=false){
    if(this.state==='blocked'&&!takeOver)return;
    if(this.saving){this.again=true;return;}
    this.saving=true;
    try{
      const base=Number(read(BASE));
      const body={device:deviceId(),baseRev:Number.isInteger(base)&&read(BASE)!==null?base:null,takeOver,data:{keys:savedKeys(),summary:this.summary(),savedAt:new Date().toISOString()}};
      const response=await fetch('/api/backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(10000)});
      const result=await response.json().catch(()=>({}));
      if(response.status===409)this.state='blocked';
      else if(!response.ok)throw Error(result.error||'Backup failed');
      else{write(BASE,String(result.rev));this.state='saved';this.savedAt=Date.now();}
    }catch{this.state='offline';this.schedule(30000);}
    finally{this.saving=false;this.onChange();if(this.again){this.again=false;this.schedule(500);}}
  }
  async latest(){
    const response=await fetch('/api/backup',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(result.error||'The backup could not be reached. Check the internet connection.');
    return result.backup;
  }
  // Replace this laptop's BINGO data with the backup, then claim the backup for this laptop.
  async restore(backup){
    try{for(const key of Object.keys(savedKeys()))localStorage.removeItem(key);}catch{}
    for(const [key,value] of Object.entries(backup.data.keys||{}))if(key.startsWith(PREFIX)&&!LOCAL_ONLY.has(key)&&typeof value==='string')write(key,value);
    write(BASE,String(backup.rev));this.state='idle';
    await this.save();
  }
}
