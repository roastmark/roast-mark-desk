import {z} from 'zod';
import {put,list,get,config,secret,now} from './store.mjs';
import {chat} from './ai.mjs';
import {request,limitedBody,ActionError} from './network.mjs';
export const topicSchema=z.object({topics:z.array(z.object({title:z.string().min(3).max(80),angle:z.string(),hook:z.string(),keywords:z.array(z.string())})).min(1).max(8)});
export const scriptSchema=z.object({title:z.string(),description:z.string(),scenes:z.array(z.object({duration:z.number().min(2).max(15),visual:z.string(),narration:z.string(),caption:z.string().max(70),keywords:z.array(z.string()),transition:z.enum(['cut','fade'])})).min(3).max(12)});
export async function collectSource(source){
 if(source.type==='manual')return put('knowledge',{title:source.title,text:source.text,tags:source.tags||[],source:source.title,sourceType:'manual',sourceId:source.id,collected_at:now()},list('knowledge').find(x=>x.sourceId===source.id)?.id);
 const res=await request(source.url);const raw=(await limitedBody(res,2*1024*1024)).toString();const text=raw.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,16000);
 if(text.length<40)throw new ActionError('数据源内容不足或需要登录；请补充可访问来源');
 const prev=list('knowledge').find(x=>x.sourceId===source.id);
 return put('knowledge',{title:source.title,text,tags:config().keywords,source:source.url,sourceType:'web',sourceId:source.id,collected_at:now()},prev?.id);
}
export function creationContext(run){return {niche:run.config.niche,audience:run.config.audience,brand:run.config.brand,keywords:run.config.keywords,knowledge:(run.knowledgeIds||[]).map(get).filter(Boolean).map(({id,title,text,source,collected_at})=>({id,title,text:text.slice(0,5000),source,collected_at})),references:(run.referenceIds||[]).map(get).filter(Boolean).map(({id,analysis})=>({id,analysis})),strategy:run.strategyId?get(run.strategyId):null,previousTitles:list('topics').map(x=>x.title).slice(0,60)};}
export async function topicsFor(run){
 const ctx=creationContext(run);let result,method;
 if(secret('AI_API_KEY')){result=await chat('你是咖啡短视频编辑。基于输入资料与已经启用的复盘策略创作4个不同选题。禁止复制对标原文；不要把编辑建议当趋势证据。输出 {topics:[{title,angle,hook,keywords:[]}]}。',ctx,topicSchema);method='ai';}
 else {const pool=[
 ['手冲总是苦？先只改变一个变量','一次只改研磨粗细，记录同豆同粉水比的味觉差异','别急着换豆，先把变量减下来',['手冲','研磨','咖啡豆']],
 ['咖啡店开门前，杯子里的第一分钟','用准备、萃取、出杯三段讲门店日常','开门前，先认真做好这一杯',['门店','开机','意式']],
 ['一杯手冲，从称豆到最后一滴','完整呈现原创冲煮过程，参数仅作示例','今天用一杯咖啡，留住片刻安静',['称豆','注水','手冲']],
 ['同一支豆子，为什么每次喝起来不同','用单一变量记录法给新手一个可执行练习','下次冲煮，先记下这三件事',['咖啡豆','冲煮','记录']],
 ['意式浓缩流速快，先检查什么','先记录粉量、出液量和时间，再讨论调整','先记下结果，再决定怎么调',['意式','萃取','浓缩']],
 ['收店前，再认真洗一次咖啡器具','用真实清洁流程展示经营日常','好喝的下一杯，从这次清洁开始',['清洁','门店','日常']],
 ['不靠设备升级，练习描述一杯咖啡','记录香气、酸甜与余韵，避免绝对化描述','这一杯，你能说出哪一种感觉',['品饮','风味','咖啡']],
 ['把注水放慢，看清这一杯的变化','展示注水动作与粉床变化，不宣称唯一标准','先看清动作，再试着找到自己的节奏',['注水','手冲','粉床']]
 ];const seen=new Set(ctx.previousTitles);const available=pool.filter(x=>!seen.has(x[0]));if(!available.length)throw new ActionError('本地选题模板已用完。请连接 AI 或添加新的选题，避免重复生产。');
 result={topics:available.slice(0,4).map(([title,angle,hook,keywords])=>({title,angle,hook,keywords}))};method='local-template';}
 return result.topics.map(t=>put('topics',{...t,runId:run.id,method,knowledgeIds:run.knowledgeIds,referenceIds:run.referenceIds,strategyId:run.strategyId,status:'generated'}));
}
export async function scriptFor(run,topic){
 const ctx=creationContext(run);let data,method;
 if(secret('AI_API_KEY')){data=await chat('生成可直接剪辑的原创竖屏咖啡视频脚本。总时长接近 duration 秒。字幕简短，每镜不超过25汉字，旁白与画面对应。transition 只能为 cut 或 fade。应用 strategy.rules 并在画面中可执行。输出 {title,description,scenes:[{duration,visual,narration,caption,keywords:[],transition}]}。',{...ctx,topic,duration:run.config.duration},scriptSchema);method='ai';}
 else {const duration=run.config.duration/5;const rule=ctx.strategy?.rules?.find(x=>x.enabled);data={title:topic.title,description:`${topic.hook}\n${topic.angle}\n#咖啡 #咖啡日常 #${run.config.brand}`,scenes:[
 {duration,visual:'咖啡成品或萃取特写',narration:topic.hook,caption:rule?'先看这一杯，再记住一个方法':topic.hook,keywords:topic.keywords,transition:'fade'},
 {duration,visual:'称豆、准备器具的真实过程',narration:'先记录这次的豆子和用量。',caption:'先记录豆子与用量',keywords:['称豆','咖啡豆','准备'],transition:'cut'},
 {duration,visual:'研磨或布粉操作的近景',narration:'每次只改变一个变量。',caption:'一次只改变一个变量',keywords:['研磨','意式','布粉'],transition:'cut'},
 {duration,visual:'注水或萃取过程的连续画面',narration:'仔细观察过程，把结果记下来。',caption:'看过程，也记录结果',keywords:['注水','手冲','萃取'],transition:'fade'},
 {duration,visual:'出杯与品饮的收尾画面',narration:'找到适合自己的一杯。',caption:'下一杯，按自己的口味调整',keywords:['成品','品饮','咖啡'],transition:'fade'}]};method='local-template';}
 data=scriptSchema.parse(data);const total=data.scenes.reduce((s,x)=>s+x.duration,0);if(total>120)throw new ActionError('脚本总时长超过120秒，请调整脚本');
 return put('scripts',{...data,runId:run.id,topicId:topic.id,method,totalDuration:total,strategyId:run.strategyId,appliedRules:ctx.strategy?.rules?.filter(r=>r.enabled)||[]});
}
export function latestMetrics(){const out=new Map();for(const m of list('metrics'))if(!out.has(m.publicationId))out.set(m.publicationId,m);return [...out.values()];}
export function reviewMetrics(runId){
 const all=latestMetrics(),scoped=runId?all.filter(m=>get(m.publicationId)?.runId===runId):all;if(!scoped.length)throw new ActionError('暂无真实发布数据。请连接平台采集，或导入后台实际指标。');
 const withCompletion=scoped.filter(m=>m.completionRate!=null),avg=withCompletion.length?withCompletion.reduce((s,m)=>s+m.completionRate,0)/withCompletion.length:null;
 const evidence=scoped.map(m=>({publicationId:m.publicationId,metricsId:m.id,views:m.views,completionRate:m.completionRate,source:m.source}));
 const suggestions=[];if(avg!==null&&avg<0.35)suggestions.push({type:'hook',text:'下一轮试验：开头先展示成品，并在前3秒交代观众能得到什么。',basis:`${withCompletion.length} 条作品的完播率算术均值为 ${(avg*100).toFixed(1)}%；这只是试验线索，不能归因为开头。`});
 suggestions.push({type:'clarity',text:'每条只讲一个可执行的咖啡动作，并让字幕与实际素材一致。',basis:'编辑建议；不是后台数据推导出的因果结论。'});
 const review=put('reviews',{runId:runId||null,evidence,sampleSize:scoped.length,averageCompletion:avg,suggestions,limitations:['不同发布时间、受众和流量来源会影响表现','未通过对照试验验证因果关系',...(scoped.length<3?['不足3条作品，仅供观察，暂不启用数据驱动策略']:[])]});
 const previous=list('strategies')[0];const strategy=put('strategies',{version:(previous?.version||0)+1,reviewId:review.id,sampleSize:scoped.length,rules:suggestions.map(s=>({...s,enabled:scoped.length>=3})),note:scoped.length>=3?'供下一轮创作试验，保留历史版本':'样本不足，建议已记录，数据驱动规则暂不启用'});
 return {review,strategy};
}
