import {DatabaseSync} from 'node:sqlite';
import {mkdirSync, chmodSync, existsSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {randomUUID, randomBytes, createCipheriv, createDecipheriv} from 'node:crypto';

export const root = resolve(import.meta.dirname, '..');
export const dataDir = resolve(process.env.DATA_DIR || join(root, 'data'));
for (const d of ['', 'media', 'renders', 'references', 'uploads', 'exports']) mkdirSync(join(dataDir,d), {recursive:true});
export const db = new DatabaseSync(join(dataDir,'workshop.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS entities(id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS entities_kind ON entities(kind);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, run_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER DEFAULT 0, available_at INTEGER DEFAULT 0, error TEXT, UNIQUE(run_id,stage));
 CREATE TABLE IF NOT EXISTS secrets(name TEXT PRIMARY KEY, value TEXT NOT NULL);`);
chmodSync(join(dataDir,'workshop.sqlite'),0o600);
const keyFile=join(dataDir,'.key');
if (!existsSync(keyFile)) writeFileSync(keyFile,randomBytes(32),{mode:0o600});
const key=readFileSync(keyFile);
export const now=()=>new Date().toISOString();
export const id=()=>randomUUID();
export function put(kind, data, entityId=data.id||id()) {
 const prev=get(entityId); const t=now(); const value={...data,id:entityId,created_at:prev?.created_at||t,updated_at:t};
 db.prepare('INSERT INTO entities VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(entityId,kind,JSON.stringify(value),value.created_at,t); return value;
}
export function get(entityId){const r=db.prepare('SELECT data FROM entities WHERE id=?').get(entityId);return r?JSON.parse(r.data):null;}
export function list(kind){return db.prepare('SELECT data FROM entities WHERE kind=? ORDER BY created_at DESC,rowid DESC').all(kind).map(r=>JSON.parse(r.data));}
export function remove(entityId){db.prepare('DELETE FROM entities WHERE id=?').run(entityId);}
let txDepth=0;
export function transaction(fn){if(txDepth)return fn();db.exec('BEGIN IMMEDIATE');txDepth++;try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}finally{txDepth--;}}
export function secret(name,value){
 if(value!==undefined){if(value===''){db.prepare('DELETE FROM secrets WHERE name=?').run(name);return;}
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),enc=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 db.prepare('INSERT OR REPLACE INTO secrets VALUES(?,?)').run(name,Buffer.concat([iv,cipher.getAuthTag(),enc]).toString('base64'));}
 const row=db.prepare('SELECT value FROM secrets WHERE name=?').get(name);if(!row)return process.env[name]||'';
 const b=Buffer.from(row.value,'base64'),dec=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));dec.setAuthTag(b.subarray(12,28));return Buffer.concat([dec.update(b.subarray(28)),dec.final()]).toString('utf8');
}
export function config(){return get('config');}
export function log(level,message,context={}) {return put('events',{level,message,...context});}
export function safeError(e){let s=String(e?.message||e);for(const n of ['AI_API_KEY','PEXELS_API_KEY','DOUYIN_CONNECTOR_TOKEN','CHANNELS_CONNECTOR_TOKEN']){const v=secret(n);if(v)s=s.split(v).join('[已隐藏]');}return s.slice(0,1200);}
if(!get('config')) put('config',{
 name:'咔嚓工坊',niche:'咖啡',audience:'喜欢咖啡、想学会在家冲煮的日常爱好者',brand:'RoastMark',keywords:['手冲咖啡','咖啡日常','意式萃取','咖啡知识'],
 localPaths:[],platforms:['douyin','channels'],slots:['12:00','18:00'],timezone:'Asia/Shanghai',autoEnabled:false,autoGenerate:false,
 engine:'ffmpeg',duration:20,width:1080,height:1920,assetPolicy:'local',voice:false,
 aiBaseUrl:process.env.AI_BASE_URL||'https://api.openai.com/v1',aiModel:process.env.AI_MODEL||'gpt-4.1-mini',imageModel:process.env.AI_IMAGE_MODEL||'gpt-image-1',
 douyinUrl:process.env.DOUYIN_CONNECTOR_URL||'',channelsUrl:process.env.CHANNELS_CONNECTOR_URL||''
 },'config');
if(!list('knowledge').length) for(const item of [
 {title:'手冲参数是起点',text:'粉水比、研磨、水温和注水方式会共同影响风味。用同一支豆子一次只改变一个变量，并记录口感。示范参数需要标明为示例。',tags:['手冲','冲煮']},
 {title:'拍摄真实制作过程',text:'优先使用称豆、研磨、注水、萃取、出杯和品饮等原创片段。画面与旁白必须对应，不把生成画面当成门店实拍。',tags:['日常','门店']},
 {title:'表达清楚的咖啡内容',text:'每条内容集中回答一个问题，先说明观众能得到什么，再展示操作与结果。不要声称咖啡可以治疗疾病，不伪造商品效果。',tags:['知识','表达']}
])put('knowledge',{...item,source:'内置编辑起点，可修改；不是实时行业趋势',sourceType:'editorial',collected_at:now()});
