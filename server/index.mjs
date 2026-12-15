import {createApp} from './app.mjs';
import {startWorker} from './engine.mjs';
import {root,dataDir} from './store.mjs';
import express from 'express';
import {join} from 'node:path';
import {existsSync,openSync,writeFileSync,readFileSync,closeSync,unlinkSync} from 'node:fs';
const lock=join(dataDir,'.worker.lock');
if(existsSync(lock)){const pid=Number(readFileSync(lock,'utf8'));let alive=false;if(Number.isInteger(pid)&&pid>0)try{process.kill(pid,0);alive=true;}catch{}if(alive)throw new Error(`此数据目录已有工作台进程 ${pid}，请使用现有实例或先停止它`);unlinkSync(lock);}
const lockFd=openSync(lock,'wx',0o600);writeFileSync(lockFd,String(process.pid));closeSync(lockFd);
process.on('exit',()=>{try{if(readFileSync(lock,'utf8')===String(process.pid))unlinkSync(lock);}catch{}});
const app=createApp();
if(process.argv.includes('--dev')){const {createServer}=await import('vite');const vite=await createServer({server:{middlewareMode:true},appType:'spa'});app.use(vite.middlewares);}else{if(!existsSync(join(root,'dist/index.html')))throw new Error('请先运行 npm run build');app.use(express.static(join(root,'dist')));app.get('/{*path}',(req,res)=>res.sendFile(join(root,'dist/index.html')));}
const port=Number(process.env.PORT)||8787;const host=process.env.HOST||'127.0.0.1';if(!['127.0.0.1','::1','localhost'].includes(host))throw new Error('当前版本仅允许本机访问');
let stop;const server=app.listen(port,host,()=>{stop=startWorker();console.log(`咔嚓工坊已启动：http://${host}:${port}`);});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stop?.();server.close(()=>process.exit(0));});
