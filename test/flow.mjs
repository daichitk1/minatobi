import { launch, real } from './browser.mjs';
import assert from 'node:assert/strict';
const { browser: b, page: p, logs, entry } = await launch(1280, 720);
await p.goto(entry + '?q=low&pr=0.35');
if (!real) { await p.waitForTimeout(6000); await p.screenshot({ path: `${process.env.SHOT_DIR || 'shots'}/f_load.jpg`, type: 'jpeg' }); }
const t0 = Date.now();
await p.waitForFunction(() => window.__heli.ready, null, { timeout: real ? 600000 : 150000 });
if (real) {
  const data = await p.evaluate(() => {
    const a = window.__heli;
    return [a.maskOk, a.blds, ...a.tiles.sets.filter(s => s.need).map(s => s.t.stats.visible)];
  });
  console.log('real', data);
  assert.ok(data.every(n => n > 0), '地理院・西区・中区の実データが必要です');
}
console.log('ready', (Date.now() - t0) / 1000);
const shot = name => p.screenshot({ path: `${process.env.SHOT_DIR || 'shots'}/f_${name}.jpg`, type: 'jpeg' });
const state = () => p.evaluate(() => {
  const a = window.__heli;
  return {
    state: a.state, t: +a.t.toFixed(2), hs: a.headset, audio: a.audio.c?.state,
    vol: a.audio.master?.gain.value.toFixed(2), lp: a.audio.lp1?.frequency.value | 0,
    cap: document.getElementById('cap').textContent, fade: document.getElementById('fade').style.opacity,
    endHidden: document.getElementById('end').hidden, auto: a.gazeAuto, muted: !!a.audio.muted,
  };
});
await shot('title');
await p.click('#go');
await p.waitForFunction(() => window.__heli.t > 0);
assert.equal((await state()).state, 'fly');
for (const t of [6.5, 8.6, 12, 31.4, 33.4, 50]) {
  await p.evaluate(t => { window.__heli.t = t; }, t);
  await p.waitForFunction(t => window.__heli.t > t, t, { timeout: 60000 });
  const current = await state();
  console.log(t, current);
  assert.equal(current.hs, t >= 8.2);
  if (t === 50) await shot('cap');
}
await p.mouse.move(600, 300);
await p.mouse.down();
await p.mouse.move(800, 340, { steps: 4 });
await p.mouse.up();
assert.equal((await state()).auto, false);
await p.keyboard.press('c');
await p.keyboard.press('m');
const keys = await state();
assert.ok(keys.auto && keys.muted);
await p.evaluate(() => { window.__heli.t = 61.3; });
await p.waitForSelector('#again', { timeout: 60000 });
await shot('end');
console.log('end', await state());
await p.click('#again');
const again = await state();
console.log('again', again);
assert.ok(again.state === 'fly' && again.t < 6 && again.endHidden);
assert.ok(!logs.some(line => /PAGEERR|Shader Error|VALIDATE_STATUS/.test(line)), logs.join('\n'));
console.log([...new Set(logs)].slice(0, 15).join('\n'));
await b.close();
