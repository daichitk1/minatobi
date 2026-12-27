import { chromium } from 'playwright-core';
import fs from 'node:fs';

export const real = process.env.REAL === '1';
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const built = new URL('../dist/minatobi-heli-yokohama.html', import.meta.url);

export async function launch(width, height, html = built) {
  const site=process.env.SHOT_ASSETS==='1';
  const entry = site ? 'http://127.0.0.1:4391/' : process.env.SHOT_HTTP ? 'http://127.0.0.1:4391/minatobi-heli-yokohama.html' : html.href;
  const mesa = process.env.SHOT_LLVMPIPE === '1';
  const browser = await chromium.launch({
    ...(real && proxy ? { proxy: { server: proxy } } : {}),
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    ...(mesa ? { env: { ...process.env, EGL_PLATFORM: 'surfaceless', LIBGL_ALWAYS_SOFTWARE: '1' } } : {}),
    args: [...(mesa ? ['--use-gl=angle', '--use-angle=gl-egl', '--ozone-platform=headless'] : ['--use-angle=swiftshader']),
      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
      '--no-sandbox', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(180000); // CPU 描画時は空の事前計算中に画面取得も待たされる
  const logs = [];
  page.on('console', m => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) console.error(m.text().slice(0, 1800));
    if (m.text().startsWith('進捗')) console.log(m.text());
    else if (!/GPU stall/.test(m.text())) logs.push(m.type() + ': ' + m.text().slice(0, 1500));
  });
  page.on('pageerror', e => logs.push('PAGEERR ' + String(e.stack || e).slice(0, 1200)));
  // file: が無効な環境では HTML 本体だけを Playwright から渡す。サーバーは不要。
  if (site) {
    const dir=new URL('../dist/cloudflare/',import.meta.url);
    const files=fs.readdirSync(dir);
    await page.route(entry+'**',r=>{
      const file=new URL(r.request().url()).pathname.slice(1)||'index.html';
      if (!files.includes(file)) return r.fulfill({status:404,body:''});
      const mime={html:'text/html; charset=utf-8',js:'text/javascript',webp:'image/webp',png:'image/png'};
      return r.fulfill({body:fs.readFileSync(new URL(file,dir)),contentType:mime[file.split('.').at(-1)]});
    });
  } else if (process.env.SHOT_HTTP) {
    await page.route(entry + '*', r => r.fulfill({ body: fs.readFileSync(html), contentType: 'text/html; charset=utf-8' }));
  }
  if (real) {
    page.on('requestfailed', r => logs.push('NET ' + new URL(r.url()).host + ' ' + r.failure()?.errorText));
  } else {
    const { respond } = await import('./mock.mjs');
    await page.route(/^https:/, async r => {
      const x = await respond(r.request().url()).catch(e => { logs.push('MOCK ' + e.stack); });
      await r.fulfill(x || { status: 404, body: '', headers: { 'access-control-allow-origin': '*' } });
    });
  }
  fs.mkdirSync(process.env.SHOT_DIR || 'shots', { recursive: true });
  return { browser, page, logs, entry };
}
