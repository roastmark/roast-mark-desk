import {config,secret,put,list,now} from './store.mjs';
import {request,limitedBody,ActionError} from './network.mjs';
export const platforms={douyin:{label:'抖音',url:'douyinUrl',token:'DOUYIN_CONNECTOR_TOKEN'},channels:{label:'视频号',url:'channelsUrl',token:'CHANNELS_CONNECTOR_TOKEN'}};
export async function connector(platform,path,body){
 const p=platforms[platform];if(!p)throw new ActionError('不支持的平台');const base=config()[p.url];
 if(!base)throw new ActionError(`${p.label}尚未连接发布服务；请在设置接入有账号授权的连接器，或导出后手动发布`,'NOT_CONNECTED');
 const res=await request(`${base.replace(/\/$/,'')}${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(secret(p.token)?{Authorization:`Bearer ${secret(p.token)}`}:{})},...(body?{body:JSON.stringify(body)}:{}),timeout:60000},true);
 return JSON.parse((await limitedBody(res)).toString());
}
export async function checkConnector(platform){
 try{const data=await connector(platform,'/capabilities');if(data.platform!==platform||typeof data.publish!=='boolean'||typeof data.metrics!=='boolean'||data.protocolVersion!==1||data.idempotency!==true)throw new Error('连接器需符合协议 v1，支持幂等发布与真实能力声明');
 return put('connections',{platform,status:'connected',capabilities:data,checked_at:now()},`connection-${platform}`);
 }catch(e){return put('connections',{platform,status:'disconnected',error:e.message,checked_at:now()},`connection-${platform}`);}
}
export async function publishToPlatform(publication,run,render){
 const state=await checkConnector(publication.platform);if(state.status!=='connected')throw new ActionError(state.error,'NOT_CONNECTED');if(!state.capabilities.publish)throw new ActionError('连接器未提供发布权限');
 // A repeated call must retain this key; connector must reconcile before resubmitting.
 const idempotencyKey=publication.idempotencyKey||publication.id;
 if(['unknown','processing'].includes(publication.status)){
 const previous=await connector(publication.platform,'/status',{idempotencyKey});
 if(previous.status==='published'&&previous.platformVideoId)return previous;
 if(previous.status!=='not_found')throw new ActionError('连接器尚未确认上次提交结果，请在平台核验后再恢复','PUBLISH_UNKNOWN');
 }
 const data=await connector(publication.platform,'/publish',{idempotencyKey,title:run.title,description:run.description,video:{url:`http://127.0.0.1:${process.env.PORT||8787}/files/${render.id}/video`,sha256:render.sha256},cover:{url:`http://127.0.0.1:${process.env.PORT||8787}/files/${render.id}/cover`},aiGenerated:render.aiGenerated});
 if(!['published','processing','unknown'].includes(data.status))throw new Error('平台未返回有效的发布状态');
 if(data.status==='published'&&!data.platformVideoId)throw new Error('缺少平台作品 ID，发布结果需核验');return data;
}
export function connections(){return Object.keys(platforms).map(platform=>list('connections').find(x=>x.platform===platform)||{platform,status:'disconnected',error:'尚未接入授权连接器'});}
