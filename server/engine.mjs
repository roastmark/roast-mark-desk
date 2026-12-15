import {db,id,put,get,list,transaction,config,now,log,safeError} from './store.mjs';
import {ActionError} from './network.mjs';
import {collectSource,topicsFor,scriptFor,reviewMetrics} from './creation.mjs';
import {analyzeReference,matchScriptAssets,renderVideo,generateAsset,stockSearch,importStock,renderRemotion} from './media.mjs';
import {connector,publishToPlatform} from './connectors.mjs';
export const mainStages=['collect','references','topics','script','assets','render','schedule'];
export const stageLabels={collect:'赛道资料',references:'对标分析',topics:'选题生成',script:'脚本生成',assets:'素材匹配',render:'自动剪辑',schedule:'发布排期',publish:'平台发布',metrics:'数据采集',review:'复盘反馈'};
export function enqueue(runId,stage,at=Date.now()){
 const jobId=id();db.prepare('INSERT OR IGNORE INTO jobs(id,run_id,stage,status,available_at) VALUES(?,?,?,?,?)').run(jobId,runId,stage,'queued',at);return jobId;
}
export function startRun(options={}){
 return transaction(()=>{const c=config(),r=put('runs',{title:'咖啡创作任务',status:'queued',stage:'collect',config:structuredClone(c),nicheVersion:c.updated_at,strategyId:list('strategies')[0]?.id||null,referenceIds:options.referenceIds||list('references').filter(x=>x.status==='completed').map(x=>x.id),knowledgeIds:[],...(options.scheduledSlot?{scheduledSlot:options.scheduledSlot}:{}),mode:options.mode||'production'});enqueue(r.id,'collect');log('info','创作链路已启动',{runId:r.id});return r;});
}
export function jobs(runId){return db.prepare('SELECT * FROM jobs WHERE run_id=? ORDER BY rowid').all(runId);}
export function retryRun(runId,stage){
 const r=get(runId);if(!r)throw new ActionError('任务不存在');const waiting=jobs(runId).filter(j=>['waiting','failed'].includes(j.status)&&(!stage||j.stage===stage));if(!waiting.length)throw new ActionError('没有可恢复的失败节点');
 transaction(()=>{for(const j of waiting)db.prepare("UPDATE jobs SET status='queued',attempts=0,error=NULL,available_at=? WHERE id=?").run(Date.now(),j.id);put('runs',{...r,status:'queued',error:null},r.id);});return get(runId);
}
function updateRun(runId,data){const r=get(runId);return put('runs',{...r,...data},runId);}
function markDone(job,result={}){transaction(()=>{db.prepare("UPDATE jobs SET status='completed',error=NULL WHERE id=?").run(job.id);const run=get(job.run_id);if(!run)return;
 const idx=mainStages.indexOf(job.stage);if(run.type==='auxiliary'){updateRun(run.id,{...result,status:result.status||'completed'});}
 else if(idx>=0&&idx<mainStages.length-1){updateRun(run.id,{...result,stage:mainStages[idx+1],status:'queued'});enqueue(run.id,mainStages[idx+1]);}
 else updateRun(run.id,{...result,status:result.status||'waiting',stage:result.stage||job.stage});});}
export function nextSlot(c,after=Date.now(),occupied=[]){
 const zone=c.timezone||'Asia/Shanghai';const parts=t=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 for(let d=0;d<9;d++){const p=parts(after+d*86400000);for(const s of [...c.slots].sort()){const [h,m]=s.split(':').map(Number);let target=Date.UTC(+p.year,+p.month-1,+p.day,h,m);for(let k=0;k<3;k++){const q=parts(target);const represented=Date.UTC(+q.year,+q.month-1,+q.day,+q.hour,+q.minute,+q.second);target-=represented-Date.UTC(+p.year,+p.month-1,+p.day,h,m);}
 if(target>=after&&!occupied.includes(new Date(target).toISOString()))return new Date(target).toISOString();}}
 throw new ActionError('未来9天没有可用发布时段，请增加时段');
}
async function processJob(job){
 const r=get(job.run_id);if(!r)throw new ActionError('上游任务记录不存在');const stage=job.stage;
 if(stage==='collect'){
 const warnings=[];for(const source of list('sources'))try{await collectSource(source);}catch(e){warnings.push(`${source.title}：${safeError(e)}`);log('warning','行业来源获取失败，继续使用其他资料',{runId:r.id,detail:safeError(e)});}
 const knowledgeIds=list('knowledge').map(x=>x.id);if(!knowledgeIds.length)throw new ActionError('赛道数据库为空，请添加资料');markDone(job,{knowledgeIds,sourceWarnings:warnings});
 }else if(stage==='references'){
 const refs=[];const warnings=[];for(const refId of r.referenceIds){let ref=get(refId);if(!ref)continue;try{if(ref.status!=='completed'){const analysis=await analyzeReference(ref);ref=put('references',{...ref,status:'completed',analysis},ref.id);}refs.push(ref.id);}catch(e){warnings.push(`${ref.title}：${safeError(e)}`);put('references',{...ref,status:'waiting',error:safeError(e)},ref.id);}}
 // References are optional; failed items are never silently treated as analyzed.
 markDone(job,{referenceIds:refs,referenceWarnings:warnings});
 }else if(stage==='topics'){
 const items=await topicsFor(r);markDone(job,{topicIds:items.map(x=>x.id),selectedTopicId:items[0].id,title:items[0].title});
 }else if(stage==='script'){
 const script=await scriptFor(r,get(r.selectedTopicId));markDone(job,{scriptId:script.id,description:script.description});
 }else if(stage==='assets'){
 const script=get(r.scriptId);if(!list('assets').length&&r.config.assetPolicy==='ai')await generateAsset(`${r.title}，咖啡器具和咖啡豆特写`);
 if(!list('assets').length&&r.config.assetPolicy==='licensed'){const stock=await stockSearch('coffee');if(stock.length)await importStock(stock[0].id,'coffee');}
 const matched=await matchScriptAssets(script);const match=put('matches',{runId:r.id,scriptId:script.id,...matched});markDone(job,{matchId:match.id});
 }else if(stage==='render'){
 const render=await renderVideo(r,get(r.scriptId),get(r.matchId).scenes);
 const stored=get(render.id);if(r.config.engine==='remotion'){const remotionPath=await renderRemotion(stored);put('renders',{...stored,remotionPath},stored.id);}
 markDone(job,{renderId:render.id});
 }else if(stage==='schedule'){
 transaction(()=>{for(const platform of r.config.platforms){const existing=list('publications').find(p=>p.runId===r.id&&p.platform===platform);if(existing)continue;
 const occupied=list('publications').filter(p=>p.platform===platform&&p.status!=='cancelled').map(p=>p.scheduledAt);const scheduledAt=nextSlot(r.config,Date.now(),occupied);
 put('publications',{runId:r.id,renderId:r.renderId,platform,status:'scheduled',scheduledAt,title:r.title,idempotencyKey:`${r.id}:${platform}`});}
 markDone(job,{status:'scheduled',stage:'publish'});});
 }else if(stage.startsWith('publish:')){
 const pub=get(stage.split(':')[1]);if(!pub)throw new ActionError('发布任务不存在');if(pub.status==='published'){markDone(job,{status:'published'});return;}
 let result;try{result=await publishToPlatform(pub,r,get(pub.renderId));}catch(e){if(e.code==='NOT_CONNECTED'||e.code==='NEEDS_INPUT')throw e;put('publications',{...pub,status:'unknown',error:'提交结果需要核验；恢复时保留相同幂等键'},pub.id);throw new ActionError(`发布结果待核验：${safeError(e)}`,'PUBLISH_UNKNOWN');}
 put('publications',{...pub,...result,status:result.status,publishedAt:result.status==='published'?now():null},pub.id);
 if(result.status!=='published')throw new ActionError('平台正在处理或结果未知，请核验后恢复，避免重复发布','PUBLISH_UNKNOWN');
 transaction(()=>{markDone(job,{status:'published',stage:'metrics'});enqueue(r.id,`metrics:${pub.id}`,Date.now()+60*60000);});
 }else if(stage.startsWith('metrics:')){
 const pub=get(stage.split(':')[1]);const result=await connector(pub.platform,'/metrics',{platformVideoId:pub.platformVideoId});const metric=saveMetrics(pub,result,'connector');
 transaction(()=>{markDone(job,{status:'measured',stage:'review'});const existing=jobs(r.id).find(x=>x.stage==='review');if(existing?.status==='completed')db.prepare("UPDATE jobs SET status='queued',available_at=?,attempts=0 WHERE id=?").run(Date.now(),existing.id);else enqueue(r.id,'review');});return metric;
 }else if(stage==='review'){
 const result=reviewMetrics();markDone(job,{reviewId:result.review.id,feedbackStrategyId:result.strategy.id,status:'completed',stage:'review'});
 }else if(stage==='analyze'){
 const ref=get(r.referenceId),analysis=await analyzeReference(ref);put('references',{...ref,analysis,status:'completed',error:null},ref.id);markDone(job,{status:'completed'});
 }else if(stage==='scan'){
 const {scanLibrary}=await import('./media.mjs');const result=await scanLibrary(r.path,r.rights);markDone(job,{status:'completed',result:{count:result.assets.length,errors:result.errors}});
 }else if(stage==='generate-image'){
 const asset=await generateAsset(r.prompt);markDone(job,{status:'completed',assetId:asset.id});
 }else if(stage==='hyperframes'){
 const {renderHyperframes}=await import('./media.mjs');const render=get(r.renderId);const hyperframesPath=await renderHyperframes(render);put('renders',{...render,hyperframesVideo:hyperframesPath},render.id);markDone(job,{status:'completed'});
 }else if(stage==='remotion'){
 const render=get(r.renderId);const remotionPath=await renderRemotion(render);put('renders',{...render,remotionPath},render.id);markDone(job,{status:'completed'});
 }else throw new ActionError('未知任务类型');
}
export function saveMetrics(pub,data,source='manual'){
 const fields=['views','likes','comments','shares','saves','completionRate','averageWatchSeconds','followers'];const clean={};for(const k of fields){if(data[k]==null){clean[k]=null;continue;}if(typeof data[k]!=='number'||!Number.isFinite(data[k])||data[k]<0||(k==='completionRate'&&data[k]>1))throw new ActionError(`指标 ${k} 格式无效`,'INVALID_METRIC');clean[k]=data[k];}
 if(clean.views==null)throw new ActionError('指标至少需要真实播放量');return put('metrics',{publicationId:pub.id,platform:pub.platform,...clean,source,sampledAt:now(),platformVideoId:pub.platformVideoId});
}
export function auxiliaryRun(stage,data){return transaction(()=>{const r=put('runs',{...data,type:'auxiliary',title:data.title||stageLabels[stage]||stage,status:'queued',stage,config:config()});enqueue(r.id,stage);return r;});}
export async function workOnce(){
 const job=db.prepare("SELECT * FROM jobs WHERE status='queued' AND available_at<=? ORDER BY available_at,rowid LIMIT 1").get(Date.now());if(!job)return false;
 const claimed=db.prepare("UPDATE jobs SET status='running',attempts=attempts+1 WHERE id=? AND status='queued'").run(job.id);if(!claimed.changes)return false;job.attempts++;
 updateRun(job.run_id,{status:'running',stage:job.stage,error:null});log('info',`${stageLabels[job.stage.split(':')[0]]||job.stage}开始`,{runId:job.run_id,jobId:job.id});
 try{await processJob(job);log('info','节点执行完成',{runId:job.run_id,stage:job.stage});}
 catch(e){const error=safeError(e),transient=!e.code&&job.attempts<3;const status=transient?'queued':e.code?'waiting':'failed';db.prepare('UPDATE jobs SET status=?,available_at=?,error=? WHERE id=?').run(status,Date.now()+Math.pow(2,job.attempts)*5000,error,job.id);updateRun(job.run_id,{status:transient?'retrying':status,error,errorCode:e.code||'PROCESSING_FAILED'});
 if(job.stage==='analyze'){const ref=get(get(job.run_id).referenceId);if(ref)put('references',{...ref,status:'waiting',error},ref.id);}
 log(transient?'warning':'error',error,{runId:job.run_id,stage:job.stage});}
 return true;
}
export function scheduleTick(){
 const c=config();if(!c.autoEnabled)return;
 for(const pub of list('publications').filter(p=>p.status==='scheduled'&&Date.parse(p.scheduledAt)<=Date.now()))enqueue(pub.runId,`publish:${pub.id}`);
 // Keep collecting metrics after publication; one snapshot per six-hour window, no duplicate job keys.
 for(const pub of list('publications').filter(p=>p.status==='published')){
 const snapshots=list('metrics').filter(m=>m.publicationId===pub.id);const latest=snapshots[0];if(!latest||Date.now()-Date.parse(latest.sampledAt)>=6*3600000){const stage=`metrics:${pub.id}`,j=jobs(pub.runId).find(j=>j.stage===stage);if(!j)enqueue(pub.runId,stage);else if(j.status==='completed')db.prepare("UPDATE jobs SET status='queued',available_at=? WHERE id=?").run(Date.now(),j.id);}
 }
 if(c.autoGenerate){const pending=list('runs').filter(r=>!r.type&&!['completed','failed','waiting'].includes(r.status)&&!r.renderId);const next=nextSlot(c,Date.now()),key=next.slice(0,16);const existing=list('runs').some(r=>r.scheduledSlot===key);if(!pending.length&&!existing&&Date.parse(next)-Date.now()<=3*3600000)startRun({scheduledSlot:key});}
}
export function recover(){
 transaction(()=>{for(const j of db.prepare("SELECT * FROM jobs WHERE status='running'").all()){const publication=j.stage.startsWith('publish:');db.prepare('UPDATE jobs SET status=?,error=? WHERE id=?').run(publication?'waiting':'queued',publication?'服务重启，发布结果待核验':null,j.id);updateRun(j.run_id,{status:publication?'waiting':'queued',error:publication?'服务重启，请核验发布结果后恢复':null});}});
}
export function startWorker(){recover();let stopped=false;let busy=false;const timer=setInterval(async()=>{if(stopped||busy)return;busy=true;try{scheduleTick();await workOnce();}catch(e){log('error','任务调度异常',{detail:safeError(e)});}finally{busy=false;}},1000);return ()=>{stopped=true;clearInterval(timer);};}
