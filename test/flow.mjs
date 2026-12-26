// 操作は実際の UI から行う。CPU 描画では長くかかるため、巡航中だけ時計を先へ進める。
import { launch, real } from './browser.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLANS } from '../src/flight.js';

const cloud = process.env.SHOT_CLOUDFLARE === '1';
if (cloud && (!real || process.env.SHOT_HTTP || process.env.SHOT_ASSETS)) throw new Error('公開先の検査は REAL=1 で、SHOT_HTTP と SHOT_ASSETS を外してください。');
const { browser, page, logs, entry } = await launch(1366, 768,
  cloud ? new URL('https://minatobi.cat-and-mountain.com/') : undefined);
const shot = name => page.screenshot({ path: (process.env.SHOT_DIR || 'shots') + '/f_' + name + '.jpg', type: 'jpeg', quality:92 });
const log = (...values)=>console.log(new Date().toISOString(), ...values);
const hosts=new Set();
const failedRequests=new Map();
page.on('response', r => {
  if (r.status()===200 && r.url().startsWith('https:')) hosts.add(new URL(r.url()).host);
  if (cloud && r.status() >= 400) {
    const url=new URL(r.url());
    const name=r.status()+' '+url.host+'/'+url.pathname.split('/')[1];
    failedRequests.set(name, (failedRequests.get(name) || 0)+1);
  }
});
function snapshot(){
  const a=window.__heli, $=id=>document.getElementById(id);
  return {
    state:a.state, t:a.t, ready:a.ready, choice:a.choice, airborne:a.heli.airborne,
    onGround:a.heli.onGround, position:a.heli.pos.toArray(), speed:a.heli.speed, hs:a.headset,
    muted:a.audio.muted, guideOff:a.guideOff, auto:a.gazeAuto, paused:a.paused, phase:$('phase').textContent,
    intercom:a.audio.intercom?.sources.length, prepared:a.audio.intercom?.loaded===a.guide,
    audio:a.audio.c?.state, cap:$('words').textContent, captionVisible:+$('cap').style.opacity>0,
    endHidden:$('end').hidden, progress:a.heli.progress, chart:$('chart').hidden?null:$('chart').innerText,
    remaining:$('remain').textContent, voiceError:a.voiceError, door:a.doorOpen,
  };
}
const state=()=>page.evaluate(snapshot);
async function at(t){
  await page.evaluate(t=>{window.__heli.t=t;},t);
  await page.waitForFunction(t=>window.__heli.t>t || window.__heli.state!=='fly',t,{timeout:60000});
  return state();
}
async function ready(){
  await page.waitForFunction(()=>window.__heli?.ready || window.__heli?.state==='fail',null,{timeout:600000});
  const data = await page.evaluate(()=>{
    const a=window.__heli;
    return {state:a.state, mask:a.maskOk, blds:a.blds, sets:a.tiles.sets.map(s=>[s.id,s.t.stats.visible,s.t.stats.failed]),
      error:document.getElementById('failMsg').textContent};
  });
  log('準備', data);
  assert.equal(data.state,'title');
  if(real){
    assert.ok(data.mask>=80 && data.blds>0 && data.sets.slice(0,3).every(([,n])=>n>0));
    for(const domain of ['api.plateauview.mlit.go.jp','tile.plateauview.mlit.go.jp','assets.cms.plateau.reearth.io','cyberjapandata.gsi.go.jp']){
      assert.ok(hosts.has(domain),domain);
    }
  }
}
async function board(selector='#go'){
  await page.click(selector);
  await page.waitForFunction(()=>window.__heli.t>0 && window.__heli.state==='fly');
  const start=await state();
  assert.ok(start.t<10 && start.onGround && start.endHidden, JSON.stringify(start));
  assert.ok(start.prepared && !start.voiceError && start.audio==='running' && start.intercom>0);
  return start;
}
try{
  const response = await page.goto(entry+'?q=low&pr=0.33');
  if (cloud) {
    assert.equal(response.status(), 200);
    assert.equal(new URL(response.url()).origin, new URL(entry).origin);
    assert.equal(response.headers()['x-robots-tag'], 'noindex, nofollow');
    assert.equal(response.headers()['x-content-type-options'], 'nosniff');
    const local = readFileSync(new URL('../dist/cloudflare/index.html', import.meta.url));
    const remote = await response.body();
    if (!remote.equals(local)) {
      // HTML を受け取るブラウザには、Cloudflare が末尾に計測タグを付ける場合がある。
      const pos = local.lastIndexOf('</body>');
      const end = pos + remote.length - local.length;
      const tag = remote.subarray(pos, end).toString('utf8');
      const beacon = /^<script\b[^<>]*\bsrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js(?:\/[a-z0-9]+)?"[^<>]*\bdata-cf-beacon=[^<>]*><\/script>\n?$/i;
      assert.ok(pos > 0 && end > pos && beacon.test(tag) &&
        remote.subarray(0, pos).equals(local.subarray(0, pos)) &&
        remote.subarray(end).equals(local.subarray(pos)), '配信中の HTML が今回のビルドと異なります。');
      log('Cloudflare の計測タグを除外', end - pos, 'bytes');
    }
    log('公開版の一致を確認', entry, local.length, 'bytes');
  }
  await shot('loading');
  await page.evaluate(()=>{
    window.samples=[];
    document.getElementById('sampleAudio').addEventListener('playing',()=>{
      window.samples.push(document.getElementById('sampleText').textContent);
    });
  });
  await page.click('#listen');
  await page.waitForFunction(()=>window.samples.length===1);
  assert.equal(await page.evaluate(()=>window.samples[0]),'こんにちは。港灯へようこそ。');
  await page.waitForFunction(()=>document.getElementById('sampleText').hidden);
  assert.ok(await page.evaluate(()=>document.getElementById('sampleAudio').paused));
  await ready();
  await shot('title');
  for(const [w,h] of [[390,844],[320,620],[375,667],[844,390],[1366,768]]){
    await page.setViewportSize({width:w,height:h});
    await page.waitForTimeout(500);
    const layout = await page.evaluate(()=>{
      const title=document.getElementById('title');
      const bounds=id=>document.getElementById(id).getBoundingClientRect();
      const over=[...document.querySelectorAll('#title button,#summary')].filter(b=>b.scrollWidth>b.clientWidth+2);
      return {extra:title.scrollWidth-title.clientWidth,over:over.map(b=>b.textContent),controlsBottom:Math.max(bounds('go').bottom,bounds('listen').bottom,document.querySelector('.notice').getBoundingClientRect().bottom),footer:bounds('cred').top};
    });
    log('幅',w,h,layout);
    assert.ok(layout.extra<=1 && !layout.over.length);
    assert.ok(layout.controlsBottom<=layout.footer, JSON.stringify(layout));
    await shot('layout'+w);
    await page.locator('#go').scrollIntoViewIfNeeded();
    if(w<=844)await shot('scroll'+w);
    await page.evaluate(()=>{document.getElementById('title').scrollTop=0;});
  }
  for(const [plan,time,weather] of [['city','dusk','clear'],['park','morning','rain'],['bridge','night','cloudy']]){
    const {T}=PLANS[plan];
    for(const [attr, value] of Object.entries({plan,time,weather})){
      const button=page.locator('[data-'+attr+'="'+value+'"]');
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
    }
    await ready();
    assert.deepEqual((await state()).choice,{plan,time,weather});
    await page.click('#showMap');
    assert.ok((await state()).chart.includes(PLANS[plan].name));
    await shot(plan+'_map');
    await page.click('#closeMap');
    if(plan!=='city'){
      const count=await page.evaluate(()=>window.samples.length);
      await page.click('#listen');
      await page.waitForFunction(n=>window.samples.length>n,count);
      assert.equal(await page.evaluate(()=>window.samples.at(-1)),time==='morning'?
        'おはようございます。港灯へようこそ。':'こんばんは。港灯へようこそ。');
    }
    const start=await board();
    assert.ok(await page.evaluate(()=>document.getElementById('sampleAudio').paused));
    const greeting=await at(4.22);
    assert.ok(greeting.captionVisible && greeting.cap.includes('港灯'),JSON.stringify(greeting));
    assert.ok(!greeting.hs && greeting.onGround);
    const lift=await at(T.lift+1.35);
    assert.ok(lift.hs && lift.airborne>0 && !lift.onGround && !lift.door);
    assert.ok(lift.position[1]>start.position[1]);
    const air=await at(T.cruise+4);
    assert.ok(air.speed>0 && air.progress>0 && air.progress<1);
    assert.ok(Math.abs(air.position[1]-36.3-PLANS[plan].alt)<3);
    await page.click('#bMap');
    assert.ok((await state()).chart.includes('高度'));
    await shot(plan+'_air');
    await page.keyboard.press('Escape');
    if(plan==='city'){
      await page.mouse.move(570,260);await page.mouse.down();
      await page.mouse.move(745,345,{steps:3});await page.mouse.up();
      assert.ok(!(await state()).auto);
      await page.keyboard.press('c');
      await page.keyboard.press('m');
      assert.ok((await state()).auto && (await state()).muted);
      await page.click('#bM');
      await page.click('#bV');
      const guide=await at(92);
      assert.ok(guide.guideOff && !guide.muted && guide.captionVisible && guide.cap.includes('観覧車'));
      await shot('caption');
      await page.keyboard.press('v');
      await page.click('#bP');
      const hold=await state();
      await page.waitForTimeout(800);
      assert.equal((await state()).t,hold.t);
      assert.ok(hold.paused && !hold.guideOff && hold.intercom===0);
      await page.click('#resume');
      await page.waitForFunction(t=>window.__heli.t>t,hold.t);
      assert.ok((await state()).intercom>0);
    }
    const landing=await at(T.hover+2);
    assert.ok(landing.phase==='着陸' && !landing.onGround && landing.speed<.01);
    const landed=await at(T.touchdown+.2);
    assert.ok(landed.onGround && landed.speed===0 && landed.progress===1);
    await at(T.end-.72);
    await page.waitForSelector('#again');
    const end=await state();
    assert.ok(end.state==='done' && end.onGround && end.t===T.end && !end.endHidden && end.intercom===0);
    assert.ok(Math.hypot(...start.position.map((x,i)=>x-end.position[i]))<.02);
    await page.waitForTimeout(700);
    assert.equal((await state()).t,T.end);
    await shot(plan+'_end');
    log('到着',plan,start.position, end.position,end.t,end.remaining);
    if(plan==='city'){
      const again=await board('#again');
      assert.ok(again.t<6 && again.auto && !again.hs && !again.paused);
      await page.click('#exit');
    }else await page.click('#back');
    assert.equal((await state()).state,'title');
  }
  assert.ok(!logs.some(l=>/PAGEERR|Shader Error|VALIDATE_STATUS/.test(l)),logs.join('\n'));
  log('OK',[...hosts]);
}catch(e){
  log('失敗時の状態',await state().catch(()=>null));
  await shot('failed').catch(()=>{});
  throw e;
}finally{
  if(failedRequests.size)log('HTTP エラー集計',Object.fromEntries(failedRequests));
  log([...new Set(logs)].slice(-12));
  await browser.close();
}
