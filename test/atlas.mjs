// WebGL 初期化を待たず、実際の UI モジュールで検索、遷移、画面幅を検査する。
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const bundle=await build({stdin:{contents:`
import { interfaceFor } from './src/ui.js';
import { PLANS } from './src/flight.js';
import { guideFor } from './src/guide.js';
const app={state:'title',ready:false,select(options){
  Object.assign(this.choice,options);
  this.plan=PLANS[this.choice.plan];
  this.guide=guideFor(this.plan,this.choice.time,this.choice.weather);
  ui.update();
},choice:{plan:'city',time:'dusk',weather:'clear'}};
const ui=interfaceFor(app,'low');
app.select({});
document.getElementById('goLabel').textContent='搭乗する';
document.getElementById('load').textContent='自動飛行・日本語ガイド付き';
`,resolveDir:process.cwd()},write:false,bundle:true,format:'esm',loader:{'.geojson':'text','.png':'dataurl','.webp':'dataurl'}});
const html=readFileSync('index.html','utf8').replace('/*STYLE*/',()=>readFileSync('src/ui.css','utf8'))
  .replace('/*APP*/',()=>bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1280,height:740}});
page.setDefaultTimeout(10000);
// UI の検査用ページは全地域の音声も含む単一の HTML。CPU 描画中も読み込みを待つ。
page.setDefaultNavigationTimeout(60000);
const errors=[];
page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
const entry='http://127.0.0.1:4173/';
await page.route('**/*',r=>r.request().url().startsWith(entry)?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
mkdirSync('shots/atlas',{recursive:true});
const shot=name=>page.screenshot({path:'shots/atlas/'+name+'.jpg',quality:90});
try{
  await page.goto(entry);
  await page.click('[data-time=night]');
  await page.click('[data-weather=rain]');
  await page.click('#choose');
  await shot('all');
  assert.ok((await page.textContent('#count')).includes('306'));
  await page.selectOption('#pref','東京都');
  assert.equal(await page.locator('.destination').count(),62);
  await page.click('#sights');
  assert.equal(await page.locator('.destination').count(),23);
  assert.match(await page.textContent('#results'),/押上/);
  await page.fill('#searchCity','東京駅');
  assert.equal(await page.locator('.destination').count(),1);
  await page.click('.destination');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('body.regional');
  const q=new URL(page.url()).searchParams;
  assert.deepEqual([q.get('city'),q.get('time'),q.get('weather')],['tokyo','night','rain']);
  assert.equal(await page.textContent('h1'),'東京ヘリ遊覧');
  await page.click('#showMap');
  assert.ok(await page.isVisible('#chart'));
  assert.ok(await page.isVisible('#openScene'));
  assert.ok(await page.isVisible('#openStreet'));
  assert.match(await page.textContent('#map'),/東京駅/);
  assert.doesNotMatch(await page.textContent('#map'),/赤レンガ/);
  await shot('map');
  await page.keyboard.press('Escape');
  await page.click('#choose');
  await page.fill('#searchCity','カゾ');
  assert.equal(await page.textContent('.destination b'),'加須市');
  for(const [q,name] of [['こいしかわこうらくえん','文京区'],['東京　池袋','豊島区'],['ＪＰ－０１１０１','札幌市中央区'],['やすえき ていこう','香南市'],['ハカタク','福岡市博多区'],['おおさかしきたく','大阪市北区']]){
    await page.fill('#searchCity',q);
    assert.equal(await page.locator('.destination').count(),1,q);
    assert.equal(await page.textContent('.destination b'),name);
  }
  await page.fill('#searchCity','住所なし');
  assert.equal(await page.locator('.destination').count(),0);
  await page.click('#resetCity');
  await page.setViewportSize({width:375,height:667});
  await shot('small');
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('#atlas')));
  assert.ok(await page.isHidden('#plans'));
  await page.click('#bookingToggle');
  await page.click('[data-time=morning]');
  await page.click('[data-weather=clear]');
  assert.equal(await page.innerText('#chosenConditions'),'朝・晴れ');
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#times'));
  assert.ok(await page.isVisible('#go'));
  const problems=[];
  const testCities=['tokyo','yokohama','sumida','11245','01103','13308','12347','shinjuku','27103','kamakura','minamisatsuma','nakano','hikari','korakuen','22325','11324','01108','11107','shiba','tsukuba','omihachiman','aki','konan'];
  for (const city of testCities) {
    await page.goto(entry+'?city='+city);
    if(city==='konan'){
      assert.match(await page.textContent('#cred'),/© OpenStreetMap contributors/);
      const data=page.locator('#cred a[download]');
      await data.waitFor();
      assert.ok((await data.getAttribute('href')).startsWith('blob:'));
      const response=await data.evaluate(async a=>(await fetch(a.href)).text());
      assert.equal(response,readFileSync('src/assets/konan.geojson','utf8'));
    }
    for (const [width,height] of [[390,844],[320,620],[375,667],[844,390],[1366,768],[1080,640],[1280,720],[820,900],[1440,900],[768,1024]]){
      await page.setViewportSize({width,height});
      const layout=await page.evaluate(()=>{
        const r=selector=>document.querySelector(selector).getBoundingClientRect();
        const over=[...document.querySelectorAll('#title button,#summary')].filter(b=>b.scrollWidth>b.clientWidth+2);
        const footer=r('#cred').top, controls=Math.max(r('#go').bottom,r('#listen').bottom,r('.notice').bottom);
        let settings=false;
        const toggle=document.getElementById('bookingToggle');
        if(innerWidth<801&&innerHeight>=innerWidth){
          settings=r('#plans').height>0 || r('#bookingToggle').height<32 ||
            r('.booking').top-r('.intro').bottom<innerHeight*.275;
          toggle.click();
          settings||=!r('#plans').height || !r('#weather').height || !r('#times').height ||
            Math.round(Math.max(r('#listen').bottom,r('.notice').bottom)-footer)>0 ||
            [...document.querySelectorAll('#bookingOptions button')].some(b=>b.scrollWidth>b.clientWidth+2);
          toggle.click();
        } else settings=r('#bookingToggle').height>0||!r('#plans').height;
        const intersects=(a,b)=>a.left<b.right && b.left<a.right && a.bottom>b.top && b.bottom>a.top;
        const street=r('#showStreet');
        if(innerWidth>800||innerHeight>=innerWidth||(innerWidth>=650&&innerHeight<=609)){
          settings||=street.height<30||street.left<0||street.right>innerWidth||
            ['#showMap','#summary','h1','.booking'].some(selector=>intersects(street,r(selector)));
        }
        const scene=document.getElementById('sceneTools');
        document.getElementById('sceneName').textContent='東京スカイツリーと隅田川の橋めぐり';
        document.getElementById('sceneTime').textContent='夕暮れ　飛行 124 秒';
        scene.hidden=false;
        const tools=[...scene.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
        const sceneOver=tools.some((a,i)=>a.left<0 || a.right>innerWidth || a.bottom>footer || a.width<30 ||
          tools.some((b,j)=>j!==i && intersects(a,b)));
        scene.hidden=true;
        return {extra:document.getElementById('title').scrollWidth-innerWidth, over:over.map(b=>b.textContent),sceneOver,settings,
          overlap:Math.round(controls-footer),obscured:intersects(r('#showMap'),r('h1')) && r('h1').width<r('.intro').width-1,
          mapOver:intersects(r('#showMap'),r('#summary'))};
      });
      if(city==='tokyo' && [390,1080,844,320,1366].includes(width))await shot(city+width);
      if(layout.extra>1 || layout.over.length || layout.overlap>0 || layout.obscured || layout.mapOver || layout.sceneOver || layout.settings)problems.push([city,width,layout]);
    }
  }
  console.log('表示の問題',problems.length,JSON.stringify(problems.slice(0,10)));
  assert.equal(problems.length,0);
  assert.deepEqual(errors,[]);
  console.log('街の検索・航路図・選択条件の引き継ぎ、'+testCities.length+'地域 × 10サイズを確認');
} finally {await browser.close();}
