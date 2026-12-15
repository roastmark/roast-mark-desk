import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {localBrowser} from '../server/media.mjs';
const base=process.env.WORKSHOP_URL||'http://127.0.0.1:8787';
const out=new URL('../data/screenshots/',import.meta.url).pathname;await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:await localBrowser()});
const page=await browser.newPage({viewport:{width:1512,height:1120}}),errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));
try{
 for(const width of [1512,390]){
  await page.setViewportSize({width,height:width===390?844:1120});
  for(const name of ['overview','pipeline','niche','references','creation','assets','calendar','analytics','settings']){
   await page.goto(`${base}/#${name}`);await page.locator('main h1').first().waitFor();await page.waitForTimeout(150);
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
   checks.push({page:name,width,overflow});if(name==='overview'||name==='assets')await page.screenshot({path:`${out}${name}-${width}.png`,fullPage:true});
  }
 }
 await page.setViewportSize({width:1440,height:1000});await page.goto(`${base}/#creation`);
 if(await page.locator('.script-row').count()){
  await page.locator('.script-row').first().click();await page.getByRole('button',{name:'预览分镜',exact:true}).click();
  const player=page.locator('.preview-player');await player.waitFor();await page.waitForTimeout(250);const box=await player.boundingBox();checks.push({player:box});
  if(!box||box.height>800||box.width>400)errors.push('分镜预览尺寸异常');await page.screenshot({path:out+'player.png'});
  await page.getByRole('button',{name:'关闭预览',exact:true}).click();
 }
 const result={checks,errors,passed:errors.length===0&&checks.every(x=>!x.overflow)};await writeFile(out+'report.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=1;
}finally{await browser.close();}
