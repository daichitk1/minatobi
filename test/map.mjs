// 一覧でも地図でも全地域を選べること、ズームを繰り返しても行き止まりがないことを検査。
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { destinations } from '../src/destinations.js';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-webgl']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  page.setDefaultTimeout(12000);
  // 単体版は音声も含めて転送する。初回ナビゲーションだけ、同時収録中の負荷を見込む。
  page.setDefaultNavigationTimeout(60000);
  const entry='http://127.0.0.1:4394/';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    assert.ok(r.request().url().startsWith(entry));
    return r.fulfill({body:readFileSync('dist/minatobi-japan.html'),contentType:'text/html; charset=utf-8'});
  });
  mkdirSync('shots/country',{recursive:true});
  const snap=name=>page.screenshot({path:'shots/country/'+name+'.jpg',quality:92});
  await page.goto(entry+'?city=all&map=1');
  await page.waitForSelector('.atlas-pin');
  assert.equal(await page.locator('#mapView path').count(),47);
  assert.equal(await page.locator('.atlas-pin').count(),9);
  await snap('japan');
  await page.locator('.atlas-pin').filter({hasText:'関東'}).click();
  await snap('kanto');
  await page.locator('.atlas-pin').filter({hasText:'東京都'}).click();
  await snap('tokyo');
  assert.equal(await page.inputValue('#pref'),'東京都');
  assert.equal(await page.locator('#results .destination').count(),62);
  await page.locator('.atlas-pin').filter({hasText:'東京23区'}).click();
  await snap('tokyo-zoom');
  await page.click('#mapUp');
  await page.click('#mapUp');
  await page.click('#mapUp');
  await page.click('#mapMode');
  assert.equal(await page.isVisible('#japanMap'),false);
  await page.click('#mapMode');
  for(const [width,height] of [[1280,720],[390,844],[320,620],[844,390]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await snap('map-'+width);
    const stats=await page.evaluate(()=>{
      const plot=document.querySelector('#mapPlot');
      const cities=()=>[...plot.querySelectorAll('.atlas-pin')];
      const bad=[],overlaps=[],markers=new Set();
      const path=[];
      const label=b=>b.getAttribute('aria-label')||b.textContent;
      let total=0;
      function visit(){
        total++;
        if(total>750 ||path.length>12)throw Error(path.join('/')+' excessive depth');
        const buttons=cities();
        const top=plot.getBoundingClientRect();
        const boxes=buttons.map(b=>b.getBoundingClientRect());
        const overflow=buttons.filter((b,i)=>boxes[i].left<top.left-.5 || boxes[i].top<top.top-.5 || boxes[i].right>top.right+.5 || boxes[i].bottom>top.bottom+.5);
        if(!buttons.length || overflow.length)bad.push([path.join('/'),overflow.map(label)]);
        for(const [i,b] of boxes.entries()){
          for(let j=0;j<i;j++){
            const a=boxes[j];
            if(a.right>b.left+1 && a.left<b.right-1 && a.bottom>b.top+1 && a.top<b.bottom-1)overlaps.push([path.join('/'),label(buttons[j]),label(buttons[i])]);
          }
        }
        for(const [i,b] of buttons.entries()){
          if(b.href){
            const url=new URL(b.href);
            if(url.searchParams.has('map'))throw Error(b.href);
            markers.add(url.searchParams.get('city'));
          }else{
            path.push(label(b));
            cities()[i].click();
            visit();
            path.pop();
            document.getElementById('mapUp').click();
          }
        }
      }
      visit();
      return {links:[...markers].sort(),total,bad,overlaps};
    });
    console.log(width,stats.total,stats.links.length,'範囲外',stats.bad.length,stats.bad.slice(0,6),'重なり',stats.overlaps.length,stats.overlaps.slice(0,6));
    assert.deepEqual(stats.links,destinations.map(d=>d.key).sort());
    assert.deepEqual(stats.bad,[]);
    assert.deepEqual(stats.overlaps,[]);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
