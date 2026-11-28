import {db} from 'hatchable';
import {access as checkAccess,headers,ORIGIN} from 'lib/community.js';
export const access='public';
export const methods=['GET','POST'];
// The draft site is allowed too, so the backup can be tested before publishing.
const ORIGINS=[ORIGIN,'https://bingo-05t9-draft.hatchable.site'];
export default async function(req,res){
 headers(res);
 if(!(await checkAccess(req)).allowed)return res.status(401).json({error:'Open BINGO and enter the community password first.'});
 if(req.method==='GET'){
  const row=(await db.query('SELECT rev,device,data,saved_at FROM bingo_game_backup WHERE id=1')).rows[0];
  return res.json({backup:row?{rev:Number(row.rev),device:row.device,data:row.data,savedAt:row.saved_at}:null});
 }
 if(!ORIGINS.includes(req.headers.origin)||!String(req.headers['content-type']||'').startsWith('application/json'))return res.status(403).json({error:'Please back up from BINGO.'});
 const {device,baseRev,takeOver,data}=req.body||{};
 if(typeof device!=='string'||!/^[0-9a-f-]{36}$/.test(device)||!data||typeof data!=='object'||!data.keys||typeof data.keys!=='object')return res.status(400).json({error:'The backup was not in the expected format.'});
 const json=JSON.stringify(data);if(json.length>500000)return res.status(413).json({error:'The backup is too large.'});
 // Only the laptop that owns the backup may overwrite it, unless this laptop has just
 // restored the latest backup (baseRev matches) or the caller started a new session (takeOver).
 const saved=(await db.query(`INSERT INTO bingo_game_backup(id,rev,device,data,saved_at) VALUES(1,1,$1,$2::jsonb,NOW())
  ON CONFLICT(id) DO UPDATE SET rev=bingo_game_backup.rev+1,device=$1,data=$2::jsonb,saved_at=NOW()
  WHERE bingo_game_backup.device=$1 OR bingo_game_backup.rev=$3 OR $4::boolean
  RETURNING rev,saved_at`,[device,json,Number.isInteger(baseRev)?baseRev:-1,takeOver===true])).rows[0];
 if(!saved)return res.status(409).json({error:'Another laptop is now the backed-up caller.'});
 return res.json({rev:Number(saved.rev),savedAt:saved.saved_at});
}
