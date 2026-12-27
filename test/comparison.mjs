// test/compare.mjs で作った比較ページを検査する。実際の都市データの取得や3Dの初期化は不要。
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { resolve,dirname,basename } from 'node:path';
import assert from 'node:assert/strict';
const file=resolve(process.argv[2]||'dist/cloudflare/comparison.html');
const pageData=readFileSync(file);
const online=!pageData.includes('data:image/jpeg;base64,');
const url='http://localhost:3181/comparison.html';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--disable-webgl','--no-sandbox']});
const page=await browser.newPage({viewport:{width:1380,height:950}});
const errors=[],images=[];
let missing=false;
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>{
  const requested=new URL(r.request().url());
  const name=basename(requested.pathname);
  if(requested.origin!==new URL(url).origin)return r.abort();
  if(name==='comparison.html')return r.fulfill({body:pageData,contentType:'text/html;charset=utf-8'});
  if(!/^comparison-[a-z0-9_-]+\.jpg$/.test(name))return r.abort();
  images.push(name);
  if(missing && name.endsWith('-after.jpg'))return r.fulfill({status:503,body:''});
  return r.fulfill({contentType:'image/jpeg',body:readFileSync(resolve(dirname(file),name))});
});
const ready=async()=>{
  await page.waitForSelector('figure[aria-busy=false]');
  return page.evaluate(()=>{
    const byId=id=>document.getElementById(id);
    const shots=[...document.images].map(i=>[i.naturalWidth,i.naturalHeight,i.currentSrc.length]);
    return {shots,place:byId('place').textContent,slider:+byId('slider').value,canZoom:!byId('zoom').hidden,
      city:new URL(byId('boarding').href).searchParams.get('city'),inspect:byId('inspect').href,street:byId('street').href};
  });
};
try {
  await page.goto(url);
  await ready();
  if(online)assert.equal(images.length,2);
  const buttons=page.locator('nav button');
  const count=await buttons.count();
  assert.ok(count);
  let detailed=0;
  for(let i=0;i<count;i++){
    await buttons.nth(i).click();
    const s=await ready();
    assert.deepEqual(s.shots[0].slice(0,2),s.shots[1].slice(0,2));
    assert.ok(s.shots.every(a=>a[0]&&a[1]));
    assert.equal(s.city,new URL(page.url()).searchParams.get('city'));
    const street=new URL(s.street).searchParams;
    assert.equal(street.get('street'),'1');
    assert.equal(street.get('city'),s.city);
    assert.equal(street.get('view'),new URL(s.inspect).searchParams.get('view'));
    assert.equal(new URL(s.inspect).searchParams.get('view'),new URL(page.url()).searchParams.get('at'));
    assert.equal(new URL(s.inspect).searchParams.get('zoom'),'0');
    if(s.canZoom){
      await page.locator('#zoom').click();
      const z=await ready();
      assert.equal(new URL(z.inspect).searchParams.get('zoom'),'30');
      assert.equal(new URL(page.url()).searchParams.get('zoom'),'1');
      assert.deepEqual(z.shots[0].slice(0,2),z.shots[1].slice(0,2));
      await page.locator('#zoom').click();
      await ready();
      detailed++;
    }
  }
  await buttons.first().click();
  await page.locator('[data-at="0"]').click();
  assert.ok(await page.locator('#left').isHidden());
  await page.locator('[data-at="50"]').click();
  await page.locator('#slider').press('ArrowRight');
  assert.equal((await ready()).slider,51);
  if((await ready()).canZoom)await page.locator('#zoom').click();
  const expected=await ready();
  const link=page.url();
  await page.goto(url);
  await page.goto(link);
  assert.deepEqual(await ready(),expected);
  for(const width of [320,375,390,620,768,835,1080,1180,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    if(width===390||width===1440)await page.screenshot({path:'shots/comparison-'+width+'.jpg',quality:93,fullPage:true});
  }
  if(online && count>1){
    missing=true;
    await buttons.nth(1).click();
    await page.waitForSelector('#problem');
    assert.ok(await page.locator('figure').isHidden());
    missing=false;
    await page.locator('#retry').click();
    await ready();
  }
  assert.deepEqual(errors,[]);
  console.log(online?'分割配信':'単独ページ',count,'画角、うち拡大対応',detailed,'か所。画面幅、境界線の操作、URLの復元と3Dへのリンクを確認');
} finally {await browser.close()}
