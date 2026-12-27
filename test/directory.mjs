import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { areasByCode, featured } from '../src/destinations.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH || '/usr/bin/chromium',
  args:['--no-sandbox','--allow-file-access-from-files','--disable-webgl']
});
try {
  mkdirSync('shots/directory',{recursive:true});
  const page=await browser.newPage();
  const errors=[], downloads=[];
  const base=process.env.SHOT_HTTP ? 'http://127.0.0.1:4391/' : new URL('../dist/',import.meta.url).href;
  if(process.env.SHOT_HTTP)await page.route(base+'*',r=>{
    const file=new URL(r.request().url()).pathname.slice(1);
    assert.ok(['minatobi-heli-yokohama.html','minatobi-japan.html'].includes(file));
    return r.fulfill({body:readFileSync(new URL('../dist/'+file,import.meta.url)),contentType:'text/html; charset=utf-8'});
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{ if(/^https?:/.test(r.url()) && r.resourceType()!=='document') downloads.push(r.url()); });
  page.setDefaultTimeout(20000);
  // 全国の音声を含む単体版の読み込みと、操作の待ち時間を分ける。
  page.setDefaultNavigationTimeout(60000);
  for(const file of ['minatobi-heli-yokohama.html?city=all','minatobi-japan.html']){
    await page.goto(base+file);
    await page.waitForSelector('.directory #results');
    assert.equal(await page.evaluate(()=>!!window.__heli),false);
    const cities=await page.locator('.destination').evaluateAll(links=>links.map(l=>new URL(l.href).searchParams.get('city')));
    assert.equal(new Set(cities).size,areasByCode.size+1);
    for(const d of areasByCode.values())assert.ok(cities.includes(d.key));
    for(const f of featured)assert.ok(cities.includes(f.key));
    assert.deepEqual(downloads,[]);
    assert.deepEqual(errors,[]);
  }
  for(const [width,height] of [[1440,900],[1280,720],[1024,768],[390,844],[320,620],[844,390]]){
    await page.setViewportSize({width,height});
    const metrics=await page.evaluate(()=>{
      const r=selector=>document.querySelector(selector).getBoundingClientRect();
      return {margin:r('#cred').top-r('#atlas').bottom, overflow:document.getElementById('results').scrollWidth-document.getElementById('results').clientWidth, list:r('#results').height};
    });
    console.log(width,metrics);
    await page.screenshot({path:'shots/directory/'+width+'.jpg',quality:92});
    assert.ok(metrics.margin>=0 && metrics.overflow<=1 && metrics.list>=90);
  }
  await page.fill('#searchCity','スカイツリー');
  assert.equal(await page.locator('.destination').count(),1);
  assert.match(await page.locator('.destination').getAttribute('href'),/city=sumida/);
  await page.goto(base+'minatobi-japan.html?city=all&pref=13&guided=1');
  await page.waitForSelector('.destination');
  assert.equal(await page.locator('.destination').count(),23);
  assert.equal(await page.inputValue('#pref'),'東京都');
  assert.equal(await page.locator('#sights').getAttribute('aria-pressed'),'true');
  assert.doesNotMatch(await page.locator('.destination').first().getAttribute('href'),/guided=|pref=/);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'shots/directory/tokyo.jpg',quality:94});
  await page.evaluate(()=>localStorage.setItem('minatobi.trips.v1',JSON.stringify(['13101','yokohama-city'])));
  await page.reload();
  await page.waitForSelector('#results .stamp');
  await page.click('#unseen');
  assert.equal(await page.locator('#results .destination').count(),22);
  await page.setViewportSize({width:320,height:620});
  await page.screenshot({path:'shots/directory/visited.jpg',quality:92});
  await page.click('#resetCity');
  await page.fill('#searchCity','横浜港');
  assert.equal(await page.textContent('#results .stamp'),'✓ 1/3');
  await page.click('#unseen');
  assert.equal(await page.locator('#results .destination').count(),1);
  await page.fill('#searchCity','おくたまえき');
  assert.equal(await page.textContent('#results .destination b'),'奥多摩町');
  await page.fill('#searchCity','府中駅');
  assert.ok((await page.locator('#results .destination').count())>=2);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(errors,[]);
  console.log('全国一覧、全リンク、未遊覧の絞り込み、地図配信前の検索を確認');
} finally {await browser.close();}
