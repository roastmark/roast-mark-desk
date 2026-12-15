import {spawn} from 'node:child_process';
import {readdir,stat,writeFile,readFile,mkdir,copyFile,chmod} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,extname,basename,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import ffprobeInstaller from '@ffprobe-installer/ffprobe';
import {z} from 'zod';
import {dataDir,root,id,put,get,list,config,secret,now} from './store.mjs';
import {ActionError,download,request,limitedBody,publicURL} from './network.mjs';
import {aiImage,chat} from './ai.mjs';
export const ffmpeg=process.env.FFMPEG_PATH||ffmpegInstaller.path;
export const ffprobe=process.env.FFPROBE_PATH||ffprobeInstaller.path;
export function command(bin,args,{timeout=300000,cwd=root,env=process.env}={}){return new Promise((res,rej)=>{
 const child=spawn(bin,args,{cwd,env,detached:true,stdio:['ignore','pipe','pipe']});let out='',err='';const timer=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{}rej(new Error('媒体处理超时，任务可以重试'));},timeout);
 child.stdout.on('data',x=>{out=(out+x).slice(-300000);});child.stderr.on('data',x=>{err=(err+x).slice(-300000);});child.on('error',e=>{clearTimeout(timer);rej(e);});child.on('close',code=>{clearTimeout(timer);if(code===0)res({out,err});else rej(new Error(`媒体工具退出 ${code}: ${err.slice(-1600)}`));});
 });}
export async function probe(file){const {out}=await command(ffprobe,['-v','quiet','-show_format','-show_streams','-of','json',file],{timeout:30000});const p=JSON.parse(out),v=p.streams.find(x=>x.codec_type==='video');if(!v)throw new Error('文件没有可读取的视频或图像');return {duration:Number(p.format.duration)||0,width:v.width,height:v.height,audio:p.streams.some(x=>x.codec_type==='audio')};}
export async function ingest(file,{name=basename(file),origin='local',rights='用户声明原创或已授权',tags=[],sourceUrl=null,aiGenerated=false}={}){
 const s=await stat(file);const assetId=createHash('sha256').update(`${file}:${s.size}:${s.mtimeMs}`).digest('hex').slice(0,32);if(get(assetId))return get(assetId);
 const metadata=await probe(file);const thumb=join(dataDir,'media',`${assetId}.jpg`);await command(ffmpeg,['-y','-i',file,'-frames:v','1','-vf','scale=480:-2',thumb],{timeout:30000});
 const extension=(extname(name)||extname(file)).toLowerCase(),kind=/\.(jpg|jpeg|png|webp)$/i.test(extension)?'image':'video';
 const mimeType={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime'}[extension]||(kind==='image'?'image/jpeg':'video/mp4');
 return put('assets',{name,path:resolve(file),thumbnail:thumb,kind,mimeType,...metadata,origin,rights,tags,sourceUrl,aiGenerated},assetId);
}
export async function scanLibrary(dir,rights){
 const base=resolve(dir);const found=[];let errors=[];async function walk(p,depth=0){if(depth>5||found.length>=300)return;for(const e of await readdir(p,{withFileTypes:true})){if(found.length>=300)break;if(e.name.startsWith('.')||/外部参考|对标素材|参考视频/.test(e.name))continue;const path=join(p,e.name);if(e.isDirectory())await walk(path,depth+1);else if(/\.(mp4|mov|m4v|jpg|jpeg|png|webp)$/i.test(e.name))found.push(path);}}
 await walk(base);const assets=[];for(const f of found)try{assets.push(await ingest(f,{rights,tags:[basename(join(f,'..')),basename(f).replace(extname(f),'')]}));}catch(e){errors.push({file:basename(f),error:e.message});}return {assets,errors};
}
export async function generateAsset(prompt){
 const result=await aiImage(prompt),dest=join(dataDir,'media',`${id()}.png`);
 if(result.b64_json)await writeFile(dest,Buffer.from(result.b64_json,'base64'));else if(result.url)await download(result.url,dest,25*1024*1024);else throw new Error('图片服务响应中没有可保存的图像');
 return ingest(dest,{name:prompt.slice(0,35),origin:'ai',rights:'AI 生成；按服务条款使用',tags:['咖啡','AI生成'],aiGenerated:true});
}
export async function stockSearch(query){if(!secret('PEXELS_API_KEY'))throw new ActionError('授权素材检索需要配置 Pexels API 密钥');const r=await request(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=8`,{headers:{Authorization:secret('PEXELS_API_KEY')}});const j=JSON.parse((await limitedBody(r)).toString());return (j.videos||[]).map(v=>({id:v.id,url:v.url,creator:v.user?.name,thumbnail:v.image,files:v.video_files.filter(f=>f.file_type==='video/mp4').sort((a,b)=>Math.abs(a.height-1920)-Math.abs(b.height-1920))}));}
export async function importStock(stockId,query){const videos=await stockSearch(query),v=videos.find(x=>String(x.id)===String(stockId));if(!v?.files.length)throw new ActionError('没有找到所选授权素材，请重新检索');const dest=join(dataDir,'media',`pexels-${v.id}.mp4`);await download(v.files[0].link,dest);return ingest(dest,{name:`Pexels 咖啡素材 ${v.id}`,origin:'licensed',rights:`Pexels License；作者 ${v.creator}；请核对使用范围`,tags:[query],sourceUrl:v.url});}
const analysisSchema=z.object({summary:z.string(),structure:z.array(z.string()),transitions:z.array(z.string()),suggestions:z.array(z.string())});
export async function analyzeReference(ref){
 let file=ref.path;
 if(!file){const link=ref.url?.match(/https?:\/\/[^\s]+/)?.[0];if(!link)throw new ActionError('请输入有效视频链接');
 file=join(dataDir,'references',`${ref.id}.mp4`);
 if(/\.(mp4|mov|webm)(\?|$)/i.test(link))await download(link,file,150*1024*1024);
 else {
 await publicURL(link);const python=join(root,'.venv','bin','python');
 if(!existsSync(python))throw new ActionError('该分享页需要链接解析器。运行 npm run setup:links，或上传可分析的视频文件。','REFERENCE_UNREADABLE');
 try{await command(python,['-m','yt_dlp','--ignore-config','--no-playlist','--no-cache-dir','--no-part','--max-filesize','150M','--socket-timeout','20','--retries','1','--format','best[ext=mp4]/best','--output',file,'--',link],{timeout:120000});}
 catch{throw new ActionError('分享链接解析失败：平台可能需要登录、链接已失效或当前解析器不支持。请上传合法取得的视频文件后继续。','REFERENCE_UNREADABLE');}
 if(!existsSync(file))throw new ActionError('没有取得可分析的视频文件，请上传文件补充','REFERENCE_UNREADABLE');
 }}
 const meta=await probe(file);if(!meta.duration)throw new ActionError('对标文件必须是有时长的视频');
 const length=Math.min(meta.duration,90);const {err}=await command(ffmpeg,['-i',file,'-t',String(length),'-vf',"select='gt(scene,0.28)',showinfo",'-an','-f','null','-'],{timeout:120000});
 const cuts=[...err.matchAll(/pts_time:([\d.]+)/g)].map(x=>Number(x[1]));const stamps=[0,...cuts,length].filter((x,i,a)=>i===0||x-a[i-1]>0.15);const shots=stamps.slice(0,-1).map((x,i)=>({start:x,end:stamps[i+1],duration:Number((stamps[i+1]-x).toFixed(2))}));
 const images=[];if(secret('AI_API_KEY'))for(const t of [0.1,length*0.25,length*0.5,length*0.8]){const f=join(dataDir,'references',`${ref.id}-${images.length}.jpg`);await command(ffmpeg,['-y','-ss',String(t),'-i',file,'-frames:v','1','-vf','scale=480:-2',f]);images.push(`data:image/jpeg;base64,${(await readFile(f)).toString('base64')}`);}
 let transcript=ref.transcript||null,transcriptSource=transcript?'user':null,transcriptionError=null;
 if(!transcript&&meta.audio&&secret('AI_API_KEY'))try{
 const audio=join(dataDir,'references',`${ref.id}.wav`);await command(ffmpeg,['-y','-i',file,'-t',String(length),'-vn','-ar','16000','-ac','1',audio]);
 const form=new FormData();form.append('model',process.env.AI_TRANSCRIBE_MODEL||'whisper-1');form.append('file',new Blob([await readFile(audio)],{type:'audio/wav'}),'audio.wav');
 const response=await request(`${config().aiBaseUrl.replace(/\/$/,'')}/audio/transcriptions`,{method:'POST',headers:{Authorization:`Bearer ${secret('AI_API_KEY')}`},body:form,timeout:120000},true);const body=JSON.parse((await limitedBody(response)).toString());transcript=body.text||null;transcriptSource=transcript?'asr':null;
 }catch{transcriptionError='自动转写未成功；可补充口播文本后重试';}
 let semantic=null;if(images.length)semantic=await chat('分析对标视频抽帧。返回 summary 字符串、structure 文案/视觉结构字符串数组、transitions 转场观察数组、suggestions 原创创作建议数组。不能从抽帧确定的运动和音频明确标注未知；transcript 可作文本依据。',{shots,transcript:transcript||'未提供；不得声称已识别口播',sampledFrames:4},analysisSchema,images);
 return {...meta,analyzedDuration:length,shots,shotCount:shots.length,averageShot:Number((length/Math.max(shots.length,1)).toFixed(2)),semantic,transcript,transcriptSource,method:semantic?'FFmpeg 镜头检测 + AI 抽帧分析':'FFmpeg 镜头检测；未做语义与文案识别',limitations:['镜头检测使用画面差异阈值，可能漏检或误检',...(meta.duration>90?['仅分析前90秒']:[]),...(!transcript?['没有转写文本，不推断完整口播文案']:[]),...(transcriptionError?[transcriptionError]:[])]};
}
export function matchAssets(script,assets=list('assets')){
 const used=new Map();return script.scenes.map(scene=>{
 const tokens=[...(scene.keywords||[]),scene.visual].join(' ').toLowerCase().split(/[\s、，,]+/).filter(Boolean);
 const ranked=assets.map(a=>({asset:a,score:tokens.reduce((s,t)=>s+(`${a.name} ${a.tags.join(' ')}`.toLowerCase().includes(t)?4:0),0)-(used.get(a.id)||0)*3})).sort((a,b)=>b.score-a.score);
 if(!ranked.length)throw new ActionError('素材库为空，请导入本地素材、授权素材或生成 AI 素材');const asset=ranked[0].asset;used.set(asset.id,(used.get(asset.id)||0)+1);return {...scene,assetId:asset.id,assetName:asset.name,matchScore:ranked[0].score,start:0};
 });
}
export async function matchScriptAssets(script){
 const assets=list('assets');if(!assets.length)throw new ActionError('素材库为空，请导入本地素材、授权素材或生成 AI 素材');
 if(!secret('AI_API_KEY'))return {method:'keyword',scenes:matchAssets(script,assets)};
 const labelSchema=z.object({description:z.string(),tags:z.array(z.string()).max(15)});
 // Index at most 30 candidate assets per run to bound provider calls; retain labels for later runs.
 const candidates=assets.slice(0,30);
 for(let i=0;i<candidates.length;i++){
  const a=candidates[i];if(a.visualDescription)continue;
  const image=`data:image/jpeg;base64,${(await readFile(a.thumbnail)).toString('base64')}`;
  const label=await chat('只描述实际看见的咖啡素材抽帧。输出 {description,tags:[]}。描述物体、器具、动作迹象；不能从单帧确认的动作明确标注。不要识别人脸、身份或门店地址。',{name:a.name},labelSchema,[image]);
  candidates[i]=put('assets',{...a,visualDescription:label.description,visualTags:label.tags},a.id);
 }
 const planSchema=z.object({matches:z.array(z.object({sceneIndex:z.number().int().nonnegative(),assetId:z.string().nullable(),reason:z.string()}))});
 const plan=await chat('为视频脚本逐镜头选择素材。只能选择输入中的资产ID。依据 visualDescription 和 visualTags，不能把文件名当作实际动作的证据。每镜返回一次 {matches:[{sceneIndex,assetId,reason}]}，索引从0开始。没有合适画面时 assetId 返回null，不要硬凑与旁白不符的镜头。',{scenes:script.scenes,candidates:candidates.map(a=>({id:a.id,description:a.visualDescription,tags:a.visualTags,kind:a.kind,duration:a.duration}))},planSchema);
 const sorted=[...plan.matches].sort((a,b)=>a.sceneIndex-b.sceneIndex);if(sorted.length!==script.scenes.length||sorted.some((m,i)=>m.sceneIndex!==i))throw new ActionError('AI 素材匹配结果缺少镜头，请重试','INVALID_AI_OUTPUT');
 const missing=sorted.filter(m=>!m.assetId);if(missing.length)throw new ActionError(`缺少符合脚本的画面：${missing.map(m=>`镜头${m.sceneIndex+1}（${script.scenes[m.sceneIndex].visual}）`).join('、')}。请补充本地、授权或 AI 素材后恢复。`,'ASSET_GAP');
 return {method:'ai-visual-index',scenes:sorted.map(m=>{const a=candidates.find(a=>a.id===m.assetId);if(!a)throw new ActionError('AI 返回了素材库以外的引用','INVALID_AI_OUTPUT');return {...script.scenes[m.sceneIndex],assetId:a.id,assetName:a.name,matchReason:m.reason,start:0};})};
}
const assTime=s=>{const cs=Math.round(s*100);return `${Math.floor(cs/360000)}:${String(Math.floor(cs/6000)%60).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`;};
const assText=s=>s.replace(/[{}\\]/g,'').replace(/\r?\n/g,'\\N').match(/.{1,17}/gu)?.join('\\N')||'';
export async function renderVideo(run,script,matched){
 const c=run.config;const dir=join(dataDir,'renders',run.id);await mkdir(dir,{recursive:true});
 let cursor=0;const subs=['[Script Info]','ScriptType: v4.00+','PlayResX: 1080','PlayResY: 1920','[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding','Style: Default,PingFang SC,58,&H00FFFFFF,&H00FFFFFF,&H00201B18,&H80000000,-1,0,0,0,100,100,1,0,1,3,1,2,100,100,420,1','[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'];
 const edl=[];
 for(let i=0;i<matched.length;i++){
  const s=matched[i],a=get(s.assetId);if(!a||!existsSync(a.path))throw new ActionError(`素材文件丢失：${s.assetName}，请重新导入`);
  const out=join(dir,`clip-${i}.mp4`),d=s.duration;subs.push(`Dialogue: 0,${assTime(cursor)},${assTime(cursor+d)},Default,,0,0,0,,${assText(s.caption)}`);
  const input=a.kind==='image'?['-loop','1','-i',a.path]:['-stream_loop','-1','-i',a.path];
  const filter=`scale=${c.width}:${c.height}:force_original_aspect_ratio=increase,crop=${c.width}:${c.height},setsar=1,fps=30,format=yuv420p${s.transition==='fade'?`,fade=t=in:st=0:d=0.16,fade=t=out:st=${Math.max(0,d-0.16)}:d=0.16`:''}`;
  await command(ffmpeg,['-y',...input,...(!a.audio?['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']:[]),'-t',String(d),'-vf',filter,'-map','0:v:0','-map',a.audio?'0:a:0':'1:a:0','-af',`aresample=48000,apad,atrim=0:${d}`,'-c:v','libx264','-preset','veryfast','-crf','21','-threads','2','-c:a','aac','-ar','48000','-ac','2',out]);
  edl.push({...s,path:a.path,mediaUrl:`/files/${a.id}/source`,kind:a.kind,timelineStart:cursor,aiGenerated:a.aiGenerated});cursor+=d;
 }
 const ass=join(dir,'captions.ass'),srt=join(dir,'captions.srt'),narration=join(dir,'narration.txt');await writeFile(ass,subs.join('\n'));
 const srtTime=s=>assTime(s).replace(/^(\d):/,'0$1:').replace('.',',')+'0';await writeFile(srt,edl.map((s,i)=>`${i+1}\n${srtTime(s.timelineStart)} --> ${srtTime(s.timelineStart+s.duration)}\n${s.caption}\n`).join('\n'));
 await writeFile(narration,edl.map(s=>s.narration).join('\n'));await writeFile(join(dir,'edl.json'),JSON.stringify({title:run.title,scenes:edl},null,2));
 await writeFile(join(dir,'concat.txt'),edl.map((_,i)=>`file 'clip-${i}.mp4'`).join('\n'));
 const video=join(dir,'video.mp4');await command(ffmpeg,['-y','-f','concat','-safe','0','-i',join(dir,'concat.txt'),'-vf',`ass=${ass}`,'-af','loudnorm=I=-16:TP=-1.5:LRA=11','-c:v','libx264','-preset','veryfast','-crf','20','-threads','2','-c:a','aac','-movflags','+faststart',video]);
 if(c.voice){const aiff=join(dir,'voice.aiff');await command('/usr/bin/say',['-v','Tingting','-r','210','-f',narration,'-o',aiff]);const voiced=join(dir,'voiced.mp4');await command(ffmpeg,['-y','-i',video,'-i',aiff,'-map','0:v:0','-map','1:a:0','-c:v','copy','-af',`apad,atrim=0:${cursor},loudnorm=I=-16:TP=-1.5:LRA=11`,'-c:a','aac','-movflags','+faststart',voiced]);await copyFile(voiced,video);}
 const cover=join(dir,'cover.jpg');await command(ffmpeg,['-y','-ss','0.5','-i',video,'-frames:v','1',cover]);
 const meta=await probe(video);if(Math.abs(meta.duration-cursor)>0.5||meta.width!==c.width||meta.height!==c.height)throw new Error('成片时长或尺寸未通过质检');
 await command(ffmpeg,['-v','error','-i',video,'-f','null','-']);
 const sha256=createHash('sha256').update(await readFile(video)).digest('hex');
 const render=put('renders',{runId:run.id,title:run.title,path:video,cover,ass,srt,edl:join(dir,'edl.json'),scenes:edl,...meta,sha256,aiGenerated:edl.some(x=>x.aiGenerated),quality:{passed:true,checks:['媒体可完整解码','时长与脚本一致','竖屏尺寸检查','字幕文件已生成'],note:'技术质检不代表人工创意审阅'}},`render-${run.id}`);
 await exportEditors(render,script);return render;
}
const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function copyWritable(source,dest){if(existsSync(dest))await chmod(dest,0o644);await copyFile(source,dest);await chmod(dest,0o644);}
export async function exportEditors(render,script){
 const dir=join(dataDir,'exports',render.id);await mkdir(join(dir,'hyperframes','compositions'),{recursive:true});await mkdir(join(dir,'hyperframes','assets'),{recursive:true});
 for(let i=0;i<render.scenes.length;i++)await copyWritable(join(dataDir,'renders',render.runId,`clip-${i}.mp4`),join(dir,'hyperframes','assets',`clip-${i}.mp4`));
 await copyFile(join(root,'node_modules','gsap','dist','gsap.min.js'),join(dir,'hyperframes','assets','gsap.min.js'));
 const hosts=render.scenes.map((s,i)=>`<div id="scene${i}" class="clip" data-composition-id="scene${i}" data-composition-src="compositions/scene${i}.html" data-start="${s.timelineStart}" data-duration="${s.duration}" data-track-index="0" data-track-kind="graphics" data-width="${render.width}" data-height="${render.height}"></div>`).join('\n');
 await writeFile(join(dir,'hyperframes','index.html'),`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><script src="assets/gsap.min.js"></script></head><body><div id="root" data-composition-id="main" data-start="0" data-duration="${render.duration}" data-width="${render.width}" data-height="${render.height}">${hosts}</div><script>window.__timelines=window.__timelines||{};window.__timelines.main=gsap.timeline({paused:true});</script></body></html>`);
 for(let i=0;i<render.scenes.length;i++){const s=render.scenes[i];await writeFile(join(dir,'hyperframes','compositions',`scene${i}.html`),`<template><style>@font-face{font-family:'CoffeeCN';src:local('PingFang SC')}#root{position:absolute;inset:0;background:#161310}.footage{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.caption{position:absolute;left:10%;right:10%;bottom:22%;text-align:center;font:700 ${Math.round(render.width*58/1080)}px 'CoffeeCN';color:white;text-shadow:0 2px 8px #000}</style><div id="root" data-composition-id="scene${i}" data-width="${render.width}" data-height="${render.height}"><video id="media${i}" class="clip footage" src="assets/clip-${i}.mp4" data-start="0" data-duration="${s.duration}" data-track-index="0" data-has-audio="true" playsinline></video><div id="caption${i}" class="clip caption" data-start="0" data-duration="${s.duration}" data-track-index="1"><span>${escapeHTML(s.caption)}</span></div></div><script>window.__timelines=window.__timelines||{};const tl=gsap.timeline({paused:true});tl.fromTo('#caption${i} span',{opacity:0},{opacity:1,duration:.2},0);window.__timelines['scene${i}']=tl;</script></template>`);}
 await writeFile(join(dir,'remotion-props.json'),JSON.stringify({title:render.title,scenes:render.scenes.map((s,i)=>({...s,src:`assets/clip-${i}.mp4`,kind:'video',loop:false}))},null,2));
 await writeFile(join(dir,'剪映导入说明.txt'),'这是剪映可导入的媒体包，不是剪映原生草稿。\n导入 video.mp4 和 captions.srt 继续编辑。逐镜头源文件与裁切时间见 edl.json。\n本机未安装剪映时，工作台不会声称已在剪映验证。\n');
 await copyFile(render.path,join(dir,'video.mp4'));await copyFile(render.srt,join(dir,'captions.srt'));await copyFile(render.edl,join(dir,'edl.json'));
 put('renders',{...render,exportDir:dir,hyperframesPath:join(dir,'hyperframes')},render.id);return dir;
}
export async function localBrowser(){
 if(process.env.HYPERFRAMES_BROWSER_PATH&&existsSync(process.env.HYPERFRAMES_BROWSER_PATH))return process.env.HYPERFRAMES_BROWSER_PATH;
 const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';if(existsSync(chrome))return chrome;
 const cache=join(homedir(),'Library','Caches','ms-playwright');if(existsSync(cache))for(const name of (await readdir(cache)).filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()){
 const path=join(cache,name,'chrome-headless-shell-mac-arm64','chrome-headless-shell');if(existsSync(path))return path;
 }return undefined;
}
export async function renderRemotion(render){const {bundle}=await import('@remotion/bundler'),{selectComposition,renderMedia}=await import('@remotion/renderer');const serveUrl=await bundle({entryPoint:join(root,'src/video/index.ts'),publicDir:render.hyperframesPath});const inputProps=JSON.parse(await readFile(join(render.exportDir,'remotion-props.json'),'utf8'));const browserExecutable=await localBrowser();const composition=await selectComposition({serveUrl,id:'CoffeeFilm',inputProps,browserExecutable});const output=join(dataDir,'renders',render.runId,'remotion.mp4');await renderMedia({composition,serveUrl,codec:'h264',outputLocation:output,inputProps,concurrency:2,browserExecutable});await probe(output);return output;}
export async function renderHyperframes(render){
 const launcher=process.env.HYPERFRAMES_LAUNCHER||'/Users/yextdlxt/.codex/skills/hyperframes/scripts/plugin-cli.mjs';if(!existsSync(launcher))throw new ActionError('没有找到 HyperFrames 启动器，请设置 HYPERFRAMES_LAUNCHER，或下载工程包继续编辑');
 const version=process.env.HYPERFRAMES_VERSION||'0.10.43',cwd=render.hyperframesPath,browser=await localBrowser(),env={...process.env,HYPERFRAMES_FFMPEG_PATH:ffmpeg,HYPERFRAMES_FFPROBE_PATH:ffprobe,...(browser?{HYPERFRAMES_BROWSER_PATH:browser}:{}),PATH:`${dirname(ffmpeg)}:${dirname(ffprobe)}:${process.env.PATH}`};
 await command(process.execPath,[launcher,'--cli-version',version,'check','--json'],{cwd,env,timeout:180000});
 await command(process.execPath,[launcher,'--cli-version',version,'preview','--background'],{cwd,env,timeout:60000});
 const output=join(dataDir,'renders',render.runId,'hyperframes.mp4');await command(process.execPath,[launcher,'--cli-version',version,'render','--output',output,'--workers','1','--no-browser-gpu','--quality','standard','--skill','hyperframes'],{cwd,env,timeout:900000});await probe(output);return output;
}
