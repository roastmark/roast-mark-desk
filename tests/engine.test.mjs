import {test,before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
const temp=await mkdtemp(join(tmpdir(),'kacha-tests-'));process.env.DATA_DIR=temp;
const {db,put,get,list,config,secret}=await import('../server/store.mjs');
const {startRun,workOnce,retryRun,jobs,nextSlot,recover,saveMetrics,scheduleTick}=await import('../server/engine.mjs');
const {command,ffmpeg,ingest,probe,matchScriptAssets}=await import('../server/media.mjs');
const {reviewMetrics,scriptFor}=await import('../server/creation.mjs');
const {publishToPlatform}=await import('../server/connectors.mjs');
const {createApp}=await import('../server/app.mjs');
const defaultConfig=structuredClone(config());
let server,url,fixture;
before(async()=>{
 fixture=join(temp,'fixture.mp4');await command(ffmpeg,['-y','-f','lavfi','-i','color=c=0x574331:s=360x640:r=30:d=2','-f','lavfi','-i','sine=frequency=220:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',fixture]);
 server=createApp().listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));url=`http://127.0.0.1:${server.address().port}`;
});
beforeEach(()=>{db.exec("DELETE FROM jobs; DELETE FROM entities WHERE kind NOT IN ('config','knowledge'); DELETE FROM secrets;");put('config',{...defaultConfig,duration:10,width:360,height:640,autoEnabled:false,autoGenerate:false,douyinUrl:'',channelsUrl:''},'config');});
after(async()=>{await new Promise(r=>server.close(r));db.close();await rm(temp,{recursive:true,force:true});});
test('链路缺少素材时等待；补充后从素材节点恢复并产出可解码成片和双平台排期',async()=>{
 const badRef=put('references',{title:'不可访问的测试来源',url:'http://127.0.0.1/invalid.mp4',status:'queued'});
 const run=startRun({referenceIds:[badRef.id]});for(let i=0;i<5;i++)await workOnce();
 assert.equal(get(run.id).stage,'assets');assert.equal(get(run.id).status,'waiting');assert.equal(jobs(run.id).find(j=>j.stage==='assets').attempts,1);
 assert.equal(get(badRef.id).status,'waiting');assert.equal(get(run.id).referenceWarnings.length,1);const originalScript=get(run.id).scriptId;
 await ingest(fixture,{tags:['咖啡','手冲'],rights:'自动化测试用合成素材'});retryRun(run.id,'assets');for(let i=0;i<3;i++)await workOnce();
 const done=get(run.id);assert.equal(done.status,'scheduled');assert.equal(done.scriptId,originalScript);assert.equal(list('renders').length,1);
 const rendered=get(done.renderId);assert.equal(rendered.quality.passed,true);const p=await probe(rendered.path);assert.ok(Math.abs(p.duration-10)<0.1);assert.equal(p.width,360);
 assert.equal(list('publications').length,2);assert.equal(jobs(run.id).every(j=>j.status==='completed'),true);
 scheduleTick();assert.equal(jobs(run.id).filter(j=>j.stage.startsWith('publish:')).length,0);
});
test('后台数据必须有真实字段，零值与缺失分开；满三作品后策略进入脚本上下文',async()=>{
 for(let i=0;i<3;i++){const p=put('publications',{runId:`test-${i}`,platform:'douyin',platformVideoId:`fixture-${i}`,status:'published'});saveMetrics(p,{views:100+i,likes:0,completionRate:0.2},'manual');}
 const result=reviewMetrics();assert.equal(result.strategy.rules[0].enabled,true);assert.equal(result.review.sampleSize,3);
 const r=startRun();assert.equal(r.strategyId,result.strategy.id);const s=await scriptFor(r,{id:'topic-fixture',title:'咖啡练习',hook:'先认真做一杯',angle:'练习',keywords:['手冲']});assert.equal(s.appliedRules.length,2);assert.equal(s.strategyId,result.strategy.id);
 const p=list('publications')[0];assert.throws(()=>saveMetrics(p,{views:5,completionRate:95}),/格式无效/);assert.throws(()=>saveMetrics(p,{likes:0}),/播放量/);assert.equal(list('metrics')[0].likes,0);assert.equal(list('metrics')[0].shares,null);
});
test('发布结果未知时先查状态，已发布作品不重复提交',async()=>{
 let publishedCalls=0,statusCalls=0;const bridge=createServer(async(req,res)=>{let body='';for await(const x of req)body+=x;res.setHeader('Content-Type','application/json');if(req.url==='/capabilities')res.end(JSON.stringify({protocolVersion:1,platform:'douyin',publish:true,metrics:true,idempotency:true}));else if(req.url==='/status'){statusCalls++;assert.equal(JSON.parse(body).idempotencyKey,'stable-key');res.end(JSON.stringify({status:'published',platformVideoId:'test-only-123'}));}else{publishedCalls++;res.end(JSON.stringify({status:'published',platformVideoId:'test-only-123'}));}}).listen(0,'127.0.0.1');await new Promise(r=>bridge.once('listening',r));
 try{put('config',{...config(),douyinUrl:`http://127.0.0.1:${bridge.address().port}`},'config');const result=await publishToPlatform({platform:'douyin',status:'unknown',id:'p1',idempotencyKey:'stable-key'},{title:'测试作品'},{});assert.equal(result.platformVideoId,'test-only-123');assert.equal(statusCalls,1);assert.equal(publishedCalls,0);}finally{await new Promise(r=>bridge.close(r));}
});
test('重启恢复普通任务；提交中的发布任务转待核验',()=>{
 const r=startRun();db.prepare("UPDATE jobs SET status='running' WHERE run_id=?").run(r.id);db.prepare('INSERT INTO jobs(id,run_id,stage,status) VALUES(?,?,?,?)').run('test-pub-job',r.id,'publish:p1','running');recover();assert.equal(jobs(r.id)[0].status,'queued');assert.equal(jobs(r.id)[1].status,'waiting');assert.equal(get(r.id).status,'waiting');
});
test('时区排期跳过占用时段，并跨日推进',()=>{
 const c={timezone:'Asia/Shanghai',slots:['12:00','18:00']};const a=nextSlot(c,Date.parse('2026-12-14T03:00:00Z'));assert.equal(a,'2026-12-14T04:00:00.000Z');const b=nextSlot(c,Date.parse('2026-12-14T03:00:00Z'),[a]);assert.equal(b,'2026-12-14T10:00:00.000Z');const n=nextSlot(c,Date.parse('2026-12-14T11:00:00Z'));assert.equal(n,'2026-12-15T04:00:00.000Z');
});
test('接口阻止跨站写入、校验设置、加密保存密钥且不回传',async()=>{
 const denied=await fetch(url+'/api/v1/runs',{method:'POST',headers:{Origin:'https://untrusted.example','Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
 const invalid=await fetch(url+'/api/v1/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({slots:['25:00']})});assert.equal(invalid.status,400);
 secret('AI_API_KEY','test-secret-only');const row=db.prepare('SELECT value FROM secrets WHERE name=?').get('AI_API_KEY');assert.ok(!row.value.includes('test-secret-only'));const settings=await (await fetch(url+'/api/v1/settings')).json();assert.equal(settings.secrets.AI_API_KEY,true);assert.ok(!JSON.stringify(settings).includes('test-secret-only'));
 const missing=await fetch(url+'/files/no-such-id/source');assert.equal(missing.status,404);
});
test('视觉索引可复用；模型报告缺镜头时等待补充，不能引用不存在的素材',async()=>{
 const asset=await ingest(fixture,{tags:['测试'],rights:'测试合成画面'});let labelCalls=0,matchCalls=0,missing=false;
 const model=createServer(async(req,res)=>{let raw='';for await(const p of req)raw+=p;const body=JSON.parse(raw);let content;if(body.messages[0].content.includes('只描述实际看见')){labelCalls++;content={description:'棕色测试色块，无咖啡器具',tags:['棕色','色块']};}else{matchCalls++;content={matches:[{sceneIndex:0,assetId:missing?null:asset.id,reason:missing?'没有符合场景的器具画面':'与测试脚本一致'}]};}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(content)}}]}));}).listen(0,'127.0.0.1');await new Promise(r=>model.once('listening',r));
 try{put('config',{...config(),aiBaseUrl:`http://127.0.0.1:${model.address().port}`},'config');secret('AI_API_KEY','test-only-token');const script={scenes:[{visual:'棕色测试画面',duration:2,caption:'测试',narration:'测试',keywords:['棕色'],transition:'cut'}]};const m=await matchScriptAssets(script);assert.equal(m.method,'ai-visual-index');assert.equal(m.scenes[0].assetId,asset.id);await matchScriptAssets(script);assert.equal(labelCalls,1);assert.equal(matchCalls,2);missing=true;await assert.rejects(matchScriptAssets(script),e=>e.code==='ASSET_GAP');}finally{await new Promise(r=>model.close(r));}
});
test('无扩展名的上传图片保留图像类型，并以正确 Content-Type 提供',async()=>{
 const uploaded=join(temp,'upload-without-extension');await command(ffmpeg,['-y','-i',fixture,'-frames:v','1','-f','image2',uploaded]);const a=await ingest(uploaded,{name:'咖啡图片.jpg',rights:'测试合成图片'});assert.equal(a.kind,'image');assert.equal(a.mimeType,'image/jpeg');const response=await fetch(`${url}/files/${a.id}/source`);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^image\/jpeg/);
});
