// 実時間の録音は GPU の待ち時間を含むので、サイトの音源と飛行経路を OfflineAudioContext で再生する。
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const folder = path.resolve(process.argv[2] || 'shots/movie');
const meta = JSON.parse(fs.readFileSync(path.join(folder, 'render.json'), 'utf8'));
const { seconds } = meta;
const rate = 48000;
const dest = path.join(folder, 'cabin.f32le');
const bundle = await build({
  stdin: {
    contents: `
      import { HeliAudio } from './src/audio.js';
      import { PLANS, makePose, pose } from './src/flight.js';
      import { guideFor } from './src/guide.js';
      window.soundtrack = { HeliAudio, PLANS, guideFor, pose, makePose };
    `,
    resolveDir: process.cwd()
  },
  define: { 'globalThis.location': 'window.filmLocation', 'window.AudioContext': 'window.FilmAudioContext', setTimeout: 'window.filmTimeout', 'Math.random': 'window.filmRandom' },
  bundle: true, write: false
});
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const page = await b.newPage();
  fs.writeFileSync(dest + '.tmp', '');
  await page.exposeFunction('saveSamples', data => fs.appendFileSync(dest + '.tmp', Buffer.from(data, 'base64')));
  await page.evaluate(city => {
    window.filmLocation={search:'?city='+encodeURIComponent(city)};
    let s = 22122026;
    window.filmRandom = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  },meta.city || 'yokohama');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const events = await page.evaluate(async ({ seconds, rate, plan: id, time, weather, city }) => {
    const { HeliAudio, PLANS, pose, makePose, guideFor } = window.soundtrack;
    const plan = PLANS[id], { T } = plan, guide = guideFor(plan, time, weather);
    if (plan.region!==city || T.end!==seconds) throw new Error('映像と音声の地域または時間が異なります');
    const ctx = new OfflineAudioContext(2, seconds * rate, rate);
    const audio = new HeliAudio(), heli = makePose();
    const queue = [], events = [];
    window.FilmAudioContext = function () { return ctx; };
    window.filmTimeout = (fn, ms) => queue.push({ fn, time: ctx.currentTime + ms / 1000 });
    audio.start();
    await audio.intercom.prepare(guide);
    audio.intercom.play(0);
    const cues = [[T.doorClose + .95, 'doorThud'], [T.headset, 'headset'], [T.touchdown, 'touch'],
      ...guide.filter(c => c.start > T.headset).map(c => [c.start - .12, 'radio'])].sort(([a],[b]) => a - b);
    if (guide.length !== audio.intercom.sources.length) throw new Error('案内音声が不足しています');
    const hz = 60;
    let hs = 0;
    function update(t) {
      while (cues.length && cues[0][0] <= t + 1e-8) {
        const [, event] = cues.shift();
        audio[event](); events.push([event, ctx.currentTime]);
      }
      for (let i = queue.length - 1; i >= 0; --i) {
        if (queue[i].time <= ctx.currentTime + .0001) queue.splice(i, 1)[0].fn();
      }
      hs += ((t >= T.headset ? 1 : 0) - hs) * (7 / hz);
      audio.update(t, {plan, weather, speed:pose(t, heli,plan).speed, headset:hs, paused:false, guideOff:false, fade:1});
    }
    // 1/60 秒ずつ音声の時計を進め、ノイズの開始や接続解除も同じ時計に合わせる。
    update(0);
    let step = ctx.suspend(1 / hz);
    const done = ctx.startRendering();
    for (let k = 1; k < seconds * hz; ++k) {
      await step;
      update(k / hz);
      if (k + 1 < seconds * hz) step = ctx.suspend((k + 1) / hz);
      await ctx.resume();
    }
    const buffer = await done;
    const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
    for (let j = 0; j < buffer.length; j += rate) {
      const pcm = new Float32Array(2 * Math.min(rate, buffer.length - j));
      for (let k = 0; k < pcm.length / 2; k++) {
        pcm[2 * k] = l[j + k]; pcm[2 * k + 1] = r[j + k];
      }
      const bytes = new Uint8Array(pcm.buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await window.saveSamples(btoa(binary));
    }
    return events;
  }, { ...meta, rate });
  if (fs.statSync(dest + '.tmp').size !== seconds * rate * 8 || !events.some(([key]) => key === 'touch')) throw new Error('音声の生成に失敗');
  fs.renameSync(dest + '.tmp', dest);
  console.log(dest, seconds + 's', rate + 'Hz', events);
} finally {
  await b.close();
}
