import { chromium } from 'playwright-core';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { areasByCode } from '../src/destinations.js';
import voices from '../src/voiceBank.js';

const folder=new URL('../dist/cloudflare/',import.meta.url);
const files=readdirSync(folder);
const local=files.filter(n=>n.startsWith('minatobi-konan-'));
assert.equal(local.length,1);
assert.equal((await import(new URL(local[0],folder))).default,readFileSync('src/assets/konan.geojson','utf8'));
const bank=files.filter(k=>/^minatobi-\d{5}-.*\.js$/.test(k));
assert.equal(bank.length,areasByCode.size);
for(const name of bank){
  const d=areasByCode.get(name.split('-')[1]);
  const {default:v}=await import(new URL(name,folder));
  const keys=['city'+d.code];
  if(d.points.length)keys.push(d.key,d.key+'_return');
  assert.deepEqual(Object.keys(v).sort(),keys.sort(),name);
  for(const k of keys)assert.deepEqual(v[k],voices[k],k);
}
console.log(bank.length+'地域の音声が単体版と一致');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/chromium',args:['--no-sandbox','--disable-webgl']});
try {
  const page=await browser.newPage();
  const base='http://127.0.0.1:4392/';
  let requests=[],bytes=0, missing=false;
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    assert.equal(url.origin+'/',base);
    const filename=url.pathname.slice(1)||'index.html';
    assert.ok(files.includes(filename),filename);
    requests.push(filename);
    if(missing && bank.includes(filename))return r.fulfill({status:404,body:''});
    const data=readFileSync(new URL(filename,folder));
    bytes+=data.length;
    return r.fulfill({body:data,contentType:{js:'text/javascript',html:'text/html; charset=utf-8',webp:'image/webp',png:'image/png'}[filename.split('.').at(-1)]});
  });
  page.setDefaultTimeout(15000);
  await page.goto(base+'?city=all');
  await page.waitForSelector('.destination');
  await page.waitForLoadState('networkidle');
  const photos=requests.filter(n=>n.endsWith('.webp'));
  console.log('初回一覧',bytes,'bytes',photos.length,'枚');
  assert.equal(photos.length,6);
  assert.ok(!requests.some(k=>k.startsWith('minatobi-main-')||bank.includes(k)||local.includes(k)) && bytes<2500000);
  // 3Dの分割ファイルが届くまで試聴などは表示しない。街の一覧には直接移動できる。
  const main='**/minatobi-main-*.js';
  const delayed=Promise.withResolvers();
  await page.route(main,async r=>{
    await delayed.promise;
    await r.abort();
  },{times:1});
  try {
    await Promise.all([page.waitForRequest(main),page.goto(base+'?city=sumida&time=day&street=1',{waitUntil:'domcontentloaded'})]);
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:800});
      assert.ok(await page.isVisible('#choose'));
      for(const id of ['listen','showMap','showStreet','qSelect','bookingToggle','go']){
        assert.ok(await page.isHidden('#'+id),id+' の準備前の表示');
      }
    }
    await page.click('#choose');
    await page.waitForSelector('.directory #results');
    assert.equal(page.url(),base+'?city=all&time=day');
  } finally { delayed.resolve(); }
  console.log('3Dの読み込み前も全国一覧に移動可能、初期化前の操作は非表示');
  for(const code of ['13101','01103',null,'13107']){
    requests=[];
    missing=code==='13107';
    await page.goto(base+(code?'?city='+code:''));
    await page.waitForSelector('#fail:not([hidden])');
    const names=requests.filter(k=>bank.includes(k));
    assert.equal(names.length,code?1:0);
    if(code)assert.equal(names[0].split('-')[1],code);
    assert.match(await page.textContent('#failMsg'),missing ? /準備中にエラー/ : /WebGL2/);
    await page.click('#changeCity');
    await page.waitForSelector('.directory #results');
  }
  console.log('選択した街のみを読み込み、音声の配信障害・WebGL 無効時にも一覧へ復帰');
}finally{await browser.close();}
