import { Color, CubeCamera, HalfFloatType, LinearMipmapLinearFilter, LinearFilter, Matrix4, Mesh, NoToneMapping, PerspectiveCamera, PlaneGeometry, Points, Quaternion, Euler, Scene, Vector3, Vector4, WebGLCubeRenderTarget, WebGLRenderer, Data3DTexture, RedFormat, UnsignedByteType, NearestFilter, RepeatWrapping, MathUtils, Raycaster, SRGBColorSpace, DataTexture } from 'three';
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, Pass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { AerialPerspectiveEffect, getECIToECEFRotationMatrix, getMoonDirectionECEF, getSunDirectionECEF, PrecomputedTexturesGenerator, SkyLightProbe, SkyMaterial, StarsGeometry, StarsMaterial, SunDirectionalLight } from '@takram/three-atmosphere';
import { CloudLayers, CloudsEffect, CloudShape, CloudShapeDetail, LocalWeather, Turbulence } from '@takram/three-clouds';
import starsBin from 'virtual:stars';
import { ORIGIN, PAD, QUALITY, SEA_Y } from './config.js';
import { ecefToWorld, worldToECEF, toLocal, drop } from './geo.js';
import { createBuildingSystem } from './buildings.js';
import { groundMaterial, loadWaterMask } from './ground.js';
import { Water } from './water.js';
import { createPad, createWheel } from './extras.js';
import { createCabin } from './cabin.js';
import { createTiles } from './tiles.js';
import { HeliAudio } from './audio.js';
import { BASE_TIME, T, clock, eye, gaze, noise, pose, tourLength } from './flight.js';

const { smoothstep: ss, lerp, clamp } = MathUtils, D = Math.PI / 180, $ = id => document.getElementById(id), q$ = new URLSearchParams(location.search);
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const app = window.__heli = { t: -1, state: 'title', ready: false, headset: false, gazeAuto: true };

// ---- 画質 ----
let store = {}; try { store = JSON.parse(localStorage.getItem('heli') || '{}'); } catch { /* 保存できない環境 */ }
const guess = () => { try { const c = document.createElement('canvas').getContext('webgl2'), e = c.getExtension('WEBGL_debug_renderer_info'), r = c.getParameter(e.UNMASKED_RENDERER_WEBGL); return /swiftshader|llvmpipe|intel|mali|adreno/i.test(r) ? 'low' : 'medium'; } catch { return 'low'; } };
const qName = q$.get('q') || store.q || guess(), Q = QUALITY[qName] || QUALITY.medium;
for (const b of document.querySelectorAll('[data-q]')) { b.setAttribute('aria-pressed', String(b.dataset.q === qName)); b.onclick = () => { try { localStorage.setItem('heli', JSON.stringify({ ...store, q: b.dataset.q })); } catch { /* 無視 */ } const u = new URL(location.href); u.searchParams.set('q', b.dataset.q); location.href = u; }; }

function fail(msg, detail) { $('fail').hidden = false; $('failMsg').textContent = msg; $('failDetail').textContent = detail || ''; app.state = 'fail'; }

let renderer;
try { renderer = new WebGLRenderer({ canvas: $('view'), antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: q$.has('shot') }); } catch (e) { fail('このブラウザでは3D表示（WebGL2）が使えません。PCのChromeかEdgeで開いてください。', String(e)); throw e; }
renderer.toneMapping = NoToneMapping; renderer.shadowMap.enabled = true; renderer.info.autoReset = false;

// ---- 共有の値 ----
const px = { value: 1 }, amb = { value: new Color() }, sunW = { value: V() }, sunCol = { value: new Color() };
const blank = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
const cubeRT = new WebGLCubeRenderTarget(64, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
const shared = { px, amb, sunW, sunCol, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), uniforms: { uTime: { value: 0 }, uGlow: { value: 0 }, uNight: { value: 0 }, uInvE: { value: 1 }, uCam: { value: V() }, uSkyCube: { value: cubeRT.texture }, uMask: { value: blank }, uMaskXf: { value: new Vector4(0, .5, 0, .5) }, uSeaY: { value: SEA_Y } } };
const Uni = shared.uniforms;

// ---- 場面 ----
const world = new Scene(), camera = new PerspectiveCamera(55, 16 / 9, 1, 200000);
const buildings = createBuildingSystem(shared); world.add(buildings.lights.points);
const wheel = createWheel(shared), pad = createPad(shared), water = new Water(shared); water.scale = Q.refl; world.add(wheel, pad, water.mesh);
const sun = new SunDirectionalLight(), skyLight = new SkyLightProbe();
for (const o of [sun, skyLight]) { o.worldToECEFMatrix.copy(worldToECEF); o.layers.enable(1); }
sun.target.position.set(0, 200, 0); skyLight.position.set(0, 200, 0); sun.distance = 1000; world.add(sun, sun.target, skyLight);
const skyMat = new SkyMaterial(); skyMat.worldToECEFMatrix.copy(worldToECEF);
const sky = new Mesh(new PlaneGeometry(2, 2), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; world.add(sky);
const starMat = new StarsMaterial({ pointSize: 1.3, intensity: 1 }); starMat.worldToECEFMatrix.copy(worldToECEF);
const stars = new Points(new StarsGeometry(starsBin.slice().buffer), starMat); stars.frustumCulled = false; stars.renderOrder = -9; stars.matrixAutoUpdate = false; world.add(stars);
const cubeScene = new Scene(), cubeSky = new SkyMaterial({ sun: false, moon: false }); cubeSky.worldToECEFMatrix.copy(worldToECEF); cubeSky.sun = false; cubeSky.moon = false; cubeSky.groundAlbedo.set(.04, .05, .06);
const cubeQuad = new Mesh(new PlaneGeometry(2, 2), cubeSky); cubeQuad.frustumCulled = false; cubeScene.add(cubeQuad); const cubeCam = new CubeCamera(.1, 1e6, cubeRT); cubeCam.position.set(0, 200, 0); cubeCam.updateMatrixWorld();

const cabin = createCabin(shared), cabCam = new PerspectiveCamera(55, 16 / 9, .02, 60);

// ---- 後処理 ----
class CabinPass extends Pass { constructor() { super('Cabin'); this.needsSwap = false; } render(r, input) { r.setRenderTarget(this.renderToScreen ? null : input); const a = r.autoClear; r.autoClear = false; r.clearDepth(); r.render(cabin.scene, cabCam); r.autoClear = a; } }
// NORMAL の mix では元の NaN が残り、ブルームで全画面に広がる。
// 補正済みの値で完全に置き換える。
class Clean extends Effect {
  constructor() {
    super('Clean', `
      void mainImage(const in vec4 c,const in vec2 uv,out vec4 o) {
        vec3 x=c.rgb;
        o=vec4(x.r>=0.&&x.r<6e4?x.r:0.,x.g>=0.&&x.g<6e4?x.g:0.,x.b>=0.&&x.b<6e4?x.b:0.,1.);
      }
    `, { blendFunction: BlendFunction.SRC });
  }
}
class Grade extends Effect { constructor() { super('Grade', `uniform float uT; float hh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  void mainImage(const in vec4 c,const in vec2 uv,out vec4 o){ vec3 x=c.rgb; float l=dot(x,vec3(.2126,.7152,.0722)); x=mix(vec3(l),x,1.14); x=mix(x,x*x*(3.-2.*x),.20); vec2 q=uv-.5; x*=1.-dot(q,q)*.42; x+=(hh(gl_FragCoord.xy+fract(uT)*97.)-.5)*(.0012+.004*sqrt(max(l,0.))); o=vec4(max(x,0.),c.a); }`, { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['uT', { value: 0 }]]) }); } update() { this.uniforms.get('uT').value = Uni.uTime.value; } }
const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: Q.msaa, depthBuffer: true });
const aerial = new AerialPerspectiveEffect(camera); aerial.worldToECEFMatrix.copy(worldToECEF);
let clouds = null;
if (Q.clouds && !q$.has('noclouds')) {
  clouds = new CloudsEffect(camera); clouds.worldToECEFMatrix.copy(worldToECEF); clouds.qualityPreset = Q.clouds; clouds.coverage = .29; clouds.lightShafts = false;
  // 低い太陽で雲の影の計算が非有限値になり、履歴に蓄積するのを防ぐ。
  // 雲そのものと太陽光による着色は残し、大気の後で一度だけ合成する。
  for (const layer of clouds.cloudLayers) layer.shadow = false;
  clouds.shadow.temporalPass = false;
  clouds.shadow.mapSize.set(32, 32);
  clouds.skipRendering = false;
  clouds.blendMode.blendFunction = BlendFunction.SRC;
  clouds.localWeatherTexture = new LocalWeather(); clouds.shapeTexture = new CloudShape(); clouds.shapeDetailTexture = new CloudShapeDetail(); clouds.turbulenceTexture = new Turbulence(); clouds.stbnTexture = blueish(); clouds.localWeatherVelocity.set(.00045, .0001);
  clouds.cloudLayers[0].altitude = 3300; clouds.cloudLayers[0].height = 480; clouds.cloudLayers[1].altitude = 4300; clouds.cloudLayers[1].height = 620; clouds.cloudLayers[2].densityScale = .0045;
}
function blueish() { const w = 128, d = 64, a = new Uint8Array(w * w * d); let k = 0; for (let z = 0; z < d; z++) for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const g = (52.9829189 * ((.06711056 * x + .00583715 * y) % 1)) % 1; a[k++] = ((g + z * .61803398875) % 1) * 255; } const t = new Data3DTexture(a, w, w, d); t.format = RedFormat; t.type = UnsignedByteType; t.minFilter = t.magFilter = NearestFilter; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.needsUpdate = true; return t; }
const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1, luminanceSmoothing: .4, intensity: .55, radius: .62, levels: 7 });
const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX }), grade = new Grade();
composer.addPass(new RenderPass(world, camera)); composer.addPass(clouds ? new EffectPass(camera, aerial, clouds) : new EffectPass(camera, aerial)); const cabPass = new CabinPass(); composer.addPass(cabPass); composer.addPass(new EffectPass(camera, new Clean())); composer.addPass(new EffectPass(camera, bloom, tone, grade)); composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));

// ---- 地図データ ----
const gmat = groundMaterial(shared); let blds = 0; const failed = new Set();
const tiles = createTiles({ quality: Q, renderer, buildings, groundMat: gmat, onMeta: (_, n) => { blds += n; }, onError: (id, e, need) => { failed.add(id); console.warn('読み込み失敗', id, e); if (need) fail('PLATEAUの配信サーバーに接続できませんでした。', 'ファイルをPCに保存し、Chrome か Edge で直接開いてください。会社や学校の回線では接続が止められていることがあります。'); } });
for (const s of tiles.sets) world.add(s.t.group);
let mask = null; loadWaterMask().then(m => { if (m.ok) { mask = m; Uni.uMask.value = m.texture; Uni.uMaskXf.value.copy(m.xf); const p = toLocal(PAD.lon, PAD.lat, 0), h = m.heightAt(p.x, p.z); app.maskOk = m.ok; if (Number.isFinite(h)) app.padH = h; } });

// ---- 大気 ----
const gen = new PrecomputedTexturesGenerator(renderer); let atmo = false;
gen.update().then(tx => { for (const m of [skyMat, cubeSky, starMat, aerial]) Object.assign(m, tx); if (clouds) Object.assign(clouds, tx); sun.transmittanceTexture = tx.transmittanceTexture; skyLight.irradianceTexture = tx.irradianceTexture; atmo = true; }).catch(e => fail('空の計算に失敗しました。', String(e)));
const sunE = V(), moonE = V(), rot = new Matrix4(), up = V(0, 1, 0), tmp = V(), tmpC = V();
const EXPO = [[3, 9], [1.4, 13], [.4, 20], [-.8, 34], [-1.8, 54], [-2.8, 86], [-4, 150], [-5.5, 280], [-7.5, 520], [-10, 800]];
function exposure(a) { if (a >= EXPO[0][0]) return EXPO[0][1]; for (let i = 0; i < EXPO.length - 1; i++) { const p = EXPO[i], q = EXPO[i + 1]; if (a <= p[0] && a >= q[0]) return Math.exp(lerp(Math.log(p[1]), Math.log(q[1]), (p[0] - a) / (p[0] - q[0]))); } return EXPO.at(-1)[1]; }
let lastSky = -1e9; const tmpK = new Color();
function updateSky(ms) {
  const date = new Date(BASE_TIME + ms); getSunDirectionECEF(date, sunE); getMoonDirectionECEF(date, moonE); getECIToECEFRotationMatrix(date, rot);
  sunW.value.copy(sunE).transformDirection(ecefToWorld); const alt = Math.asin(sunW.value.y) / D; app.sunAlt = alt; app.date = date;
  for (const m of [skyMat, cubeSky, starMat, aerial, sun, skyLight, clouds]) if (m) m.sunDirection.copy(sunE); skyMat.moonDirection.copy(moonE); aerial.moonDirection.copy(moonE);
  stars.matrix.copy(ecefToWorld).setPosition(0, 0, 0).multiply(rot); stars.matrixWorld.copy(stars.matrix);
  if (!atmo) return; sun.update(); skyLight.update(); sun.intensity = ss(alt, -.75, .6);
  skyLight.sh.getIrradianceAt(up, tmp); amb.value.setRGB(Math.max(0, tmp.x), Math.max(0, tmp.y), Math.max(0, tmp.z)); sunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
  const E = exposure(alt) * lerp(1.22, 1.08, ss(-alt, 0, 4)) * (+q$.get('ev') || 1); renderer.toneMappingExposure = E; Uni.uInvE.value = 1 / E; bloom.luminanceMaterial.threshold = 1.15 / E; bloom.luminanceMaterial.smoothing = .5 / E;
  const n = ss(-alt, -1.6, 3.6); Uni.uNight.value = n; Uni.uGlow.value = (.20 + .72 * n) / E; starMat.intensity = ss(-alt, 4.2, 9); stars.visible = app.starsOn = alt < -4.2;
  if (Math.abs(ms - lastSky) > 9000) { lastSky = ms; const p = renderer.toneMapping; cubeCam.update(renderer, cubeScene); renderer.toneMapping = p; }
}

// ---- 機体 ----
const heli = { pos: V(), quat: new Quaternion(), heading: 0, speed: 0, alt: 0, onGround: true }, look = { yaw: 0, pitch: 0, zoom: 0, drag: false }, eyeL = V(), gq = new Quaternion(), ge = new Euler(0, 0, 0, 'YXZ'), inv = new Quaternion();
const preA = new PerspectiveCamera(62, 1.9, 5, 60000), preB = new PerspectiveCamera(70, 1.9, 5, 60000); for (const c of [preA, preB]) c.userData = { w: 1280, h: 700 };
const audio = new HeliAudio(); let W = 0, H = 0, hs = 0, lastInst = 0, route = null; const pr = {};
import('./flight.js').then(m => { const o = { pos: V(), quat: new Quaternion() }; route = Array.from({ length: 80 }, (_, i) => { m.pose(T.cruise + 1 + i / 80 * tourLength / 45, o); return { x: o.pos.x, z: o.pos.z }; }); });
function placePre(c, t, az, pit) { pose(t, pr2); c.position.copy(pr2.pos); c.rotation.set(pit * D, -az * D, 0, 'YXZ'); c.updateMatrixWorld(); }
const pr2 = { pos: V(), quat: new Quaternion() };

function frame(t, dt) {
  const f = t; pose(f, heli); heli.pos.y += heli.onGround || t < T.cut ? padLift : 0;
  eye(f, eyeL); let [gy, gp] = gaze(f, heli.heading);
  if (app.gazeAuto) { look.yaw = gy; look.pitch = gp; }
  const inside = ss(f, T.door, T.seated), vib = inside * (ss(f, 9, T.lift) * .5 + .5) * (f > T.cruise ? .8 : 1.15), rt = app.time;
  const yaw = look.yaw + noise(rt * .7, 11) * .006 * inside, pit = look.pitch + noise(rt * .6, 17) * .005 * inside;
  // 主ローター由来の細かい揺れ（毎秒約20回）と、ゆったりした揺れ
  eyeL.x += .06 * Math.sin(yaw) * inside;   // 見る方へ少し身を乗り出す
  eyeL.z += -.05 * Math.cos(yaw) * inside; eyeL.y += Math.sin(rt * 124) * .00075 * vib + noise(rt * 9, 3) * .0011 * vib; eyeL.x += Math.sin(rt * 121 + 1) * .0005 * vib;
  gq.setFromEuler(ge.set(pit + Math.sin(rt * 126) * .00028 * vib, -yaw, noise(rt * .5, 23) * .004 * inside));
  camera.position.copy(eyeL).applyQuaternion(heli.quat).add(heli.pos); camera.quaternion.copy(heli.quat).multiply(gq);
  const agl = Math.max(.4, camera.position.y - SEA_Y - 3); camera.near = clamp(agl * .09, .5, 22); camera.fov = cabCam.fov = 55 - look.zoom; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  cabCam.position.copy(eyeL); cabCam.quaternion.copy(gq); cabCam.updateProjectionMatrix(); cabCam.updateMatrixWorld();
  Uni.uTime.value = rt; Uni.uCam.value.copy(camera.position); updateSky(app.clockMs ?? clock(f));
  wheel.userData.tick(rt); pad.userData.shadow.material.uniforms.uA.value = 1 - ss(heli.alt, 5, 14); pad.userData.shadow.rotation.y = -heli.heading;
  // 機内
  const open = 1 - ss(f, T.doorClose, T.doorClose + 1.05); cabin.door.rotation.y = -open * 1.22; app.doorOpen = open > .02;
  const cu = cabin.U; cu.uEye.value.copy(eyeL); inv.copy(heli.quat).invert(); cu.uSunB.value.copy(sunW.value).applyQuaternion(inv); cu.uSunC.value.copy(sunCol.value); cu.uAmbC.value.copy(amb.value); cu.uIn.value = ss(f, T.door + 1, T.seated);
  const I = Uni.uInvE.value, n = Uni.uNight.value; cabin.hemi.color.copy(amb.value); cabin.hemi.groundColor.copy(amb.value).multiplyScalar(.18); cabin.hemi.intensity = lerp(1, .85, inside); cabin.hemi.position.copy(up).applyQuaternion(inv);
  cabin.sun.color.copy(sunCol.value).lerp(tmpK.setScalar(Math.max(sunCol.value.r, sunCol.value.g, sunCol.value.b) * .55), .35); cabin.sun.intensity = .42 * ss(app.sunAlt, -.5, .9); cabin.sun.position.copy(cu.uSunB.value).multiplyScalar(10).add(cabin.sun.target.position); cabin.sun.visible = sunW.value.y > -.012; cabin.glow.intensity = I * (.14 + .22 * n); cabin.dome.intensity = I * (.21 + .14 * (1 - inside)) * (f < T.lift ? 1 : 1 - ss(f, T.lift, T.lift + 2));
  cabin.blade.uniforms.uSpin.value = -rt * 40.8 % 6.2832; cabin.head.rotation.y = noise(rt * .25, 31) * .5; cabin.head.rotation.x = noise(rt * .3, 37) * .08; cabin.pilot.position.y = Math.sin(rt * 124) * .0006 * vib;
  if (rt - lastInst > .08 || app.force) { lastInst = rt; const d = new Date(app.date.getTime() + 9 * 3600e3); ge.setFromQuaternion(heli.quat, 'YXZ'); cabin.inst.draw({ speed: heli.speed, alt: heli.alt, heading: heli.heading, roll: ge.z, pitch: ge.x, rpm: lerp(68, 102, ss(f, 9.5, T.lift - .5)), torque: lerp(18, 78, ss(f, T.lift - 1, T.lift + 1)) + noise(rt, 3) * 2, clock: `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`, x: heli.pos.x, z: heli.pos.z, route: route || [], door: app.doorOpen }); }
  hs += ((app.headset ? 1 : 0) - hs) * Math.min(1, dt * 7); app.hs = hs;
}
let padLift = 0; const ray = new Raycaster();
let padAt = -9;
function settlePad(force) { // 離着陸場を実際の地形の高さに合わせる
  if (!force && (app.time - padAt < .7 || app.t > T.lift - 3)) return; padAt = app.time;
  const p = pad.position; ray.set(tmp.set(p.x, 300, p.z), tmpC.set(0, -1, 0)); const h = ray.intersectObject(tiles.terrain.group, true)[0];
  if (h) { padLift = clamp(h.point.y - PAD.y, -4, 5); pad.position.y = PAD.y + padLift; }
}

function resize() { const r = Math.min(devicePixelRatio || 1, 2) * Q.pr / (devicePixelRatio > 1.5 ? 1.35 : 1); W = innerWidth; H = innerHeight; renderer.setPixelRatio(+q$.get('pr') || r); renderer.setSize(W, H, false); composer.setSize(W, H, false); const bw = renderer.domElement.width, bh = renderer.domElement.height; camera.aspect = cabCam.aspect = W / H; camera.userData = { w: bw, h: bh }; px.value = bh / 1080; water.setSize(bw, bh); }
addEventListener('resize', resize); resize();
$('view').addEventListener('webglcontextlost', e => { e.preventDefault(); fail('GPUのメモリが足りなくなり、表示が止まりました。', '画質を「軽い」にして開き直してください。'); $('failLow').hidden = false; });
$('failLow').onclick = () => { const u = new URL(location.href); u.searchParams.set('q', 'low'); location.href = u; };

// ---- 進行 ----
const CAP = [[1.0, 4.2, '港灯 離着陸場 ── みなとみらい'], [T.headset - .1, T.headset + 2.6, 'ヘッドセットを着けると、音がこもります'], [T.lift - 1.6, T.lift + 1.8, '機長「離陸します」'], [T.cruise + .7, T.cruise + 5.2, '数分後 ── 横浜港上空 450m'], [52.5, 60.2, '機長「まもなく、ランドマークタワーの真後ろに富士山が重なります」']];
const fired = new Set(), once = (k, c, fn) => { if (c && !fired.has(k)) { fired.add(k); fn(); } };
function script(t) {
  once('door', t > T.doorClose + .95, () => audio.doorThud()); once('hs', t > T.headset, () => { audio.headset(); app.headset = true; $('bH').setAttribute('aria-pressed', 'true'); }); once('r1', t > T.lift - 1.7, () => audio.radio()); once('r2', t > 52.4, () => audio.radio());
  const f = t < T.cut ? ss(t, T.cut - .9, T.cut - .05) : 1 - ss(t, T.cruise - .1, T.cruise + 1.1), i = 1 - ss(t, 0, 1.3), h = t > T.headset - .35 && t < T.headset + .9 ? Math.sin(Math.PI * clamp((t - T.headset + .35) / 1.25, 0, 1)) : 0;
  $('fade').style.opacity = Math.max(f, i); $('cups').style.opacity = h * .92; app.fade = 1 - .85 * f;
  const c = CAP.find(c => t >= c[0] && t <= c[1]); const el = $('cap'); if (c) { if (el.textContent !== c[2]) el.textContent = c[2]; el.style.opacity = Math.min(1, (t - c[0]) * 2.5, (c[1] - t) * 2.5); } else el.style.opacity = 0;
  once('end', t > T.end + 1.2, () => { $('end').hidden = false; });
}
app.start = () => { if (app.state !== 'title') return; audio.start(); fired.clear(); app.state = 'fly'; app.t = 0; app.headset = false; app.gazeAuto = true; look.zoom = 0; $('title').classList.add('gone'); $('end').hidden = true; $('hud').hidden = false; $('fade').style.opacity = 1; $('bH').setAttribute('aria-pressed', 'false'); };
app.restart = () => { app.state = 'title'; app.start(); };
$('go').onclick = app.start; $('again').onclick = app.restart; $('stay').onclick = () => { $('end').hidden = true; };
const tog = { h() { app.headset = !app.headset; audio.headset(); $('bH').setAttribute('aria-pressed', String(app.headset)); }, m() { audio.muted = !audio.muted; $('bM').setAttribute('aria-pressed', String(!audio.muted)); $('bM').textContent = audio.muted ? '音 オフ' : '音 オン'; }, c() { app.gazeAuto = true; look.zoom = 0; }, p() { app.paused = !app.paused; $('bP').textContent = app.paused ? '再開' : '一時停止'; } };
$('bH').onclick = tog.h; $('bM').onclick = tog.m; $('bC').onclick = tog.c; $('bP').onclick = tog.p;
addEventListener('keydown', e => { if (app.state !== 'fly' || e.metaKey || e.ctrlKey) return; const k = e.key.toLowerCase(); if (tog[k]) tog[k](); if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); tog.p(); } });
const cv = $('view'); let lp = null;
cv.addEventListener('pointerdown', e => { if (app.state !== 'fly') return; lp = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); cv.classList.add('drag'); });
cv.addEventListener('pointermove', e => { if (!lp) return; const k = camera.fov / H * D * 1.05; app.gazeAuto = false; look.yaw = clamp(look.yaw - (e.clientX - lp[0]) * k, -2.7, 2.7); look.pitch = clamp(look.pitch + (e.clientY - lp[1]) * k, -1.25, 1.1); lp = [e.clientX, e.clientY]; $('hint').classList.add('gone'); });
for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { lp = null; cv.classList.remove('drag'); });
cv.addEventListener('dblclick', tog.c); cv.addEventListener('wheel', e => { if (app.state !== 'fly') return; e.preventDefault(); look.zoom = clamp(look.zoom - e.deltaY * .02, -12, 30); }, { passive: false });
document.addEventListener('visibilitychange', () => { last = performance.now(); });

app.time = 0; let last = performance.now(), titleT = 46, shownAt = 0, still = 0;
function cams(t) {
  const l = [camera];
  if (app.state === 'title') { placePre(preA, 58, 262, -10); placePre(preB, 24, 222, -6); l.push(preA, preB); }
  else if (t < T.cruise) { placePre(preA, 57, 268, -10); placePre(preB, T.cruise + 3, 296, -10); l.push(preA, preB); }
  else { pose(t + 9, pr2); preA.position.copy(pr2.pos); preA.rotation.set(-11 * D, -(pr2.heading - 62 * D), 0, 'YXZ'); preA.updateMatrixWorld(); l.push(preA); tiles.dropCamera(preB); }
  return l;
}
app.render = (t, dt = 0) => { frame(t, dt); tiles.update(cams(t)); if (atmo) { water.mesh.visible = false; sky.visible = false; stars.visible = false; pad.visible = false; water.renderReflection(renderer, world, camera); water.mesh.visible = sky.visible = true; stars.visible = app.starsOn; pad.visible = t < T.cut + 2 && app.state !== 'title' || t < T.cut; renderer.info.reset(); composer.render(dt || 1 / 60); } };
function loop(now) {
  if (app.manual) return; requestAnimationFrame(loop); if (app.state === 'fail') return;
  const dt = Math.min(.1, (now - last) / 1000); last = now; if (!app.paused) app.time += dt;
  if (!atmo) { $('load').textContent = '空の色を計算しています'; return; }   // 空の計算が終わるまで他の処理で塞がない
  let t; if (app.state === 'title') { titleT += dt * .22; if (titleT > 58) titleT = 46; t = titleT; app.gazeAuto = true; } else { if (!app.paused) app.t += dt; t = app.t; }
  if (app.state === 'title') { cabPass.enabled = false; } else cabPass.enabled = true;
  app.render(t, dt); settlePad();
  if (app.state === 'title') {
    const p = tiles.progress(); shownAt += dt; still = p.act < 3 && p.loaded > 20 ? still + dt : 0; const r = p.loaded / Math.max(1, p.loaded + p.pending);
    if (!app.ready) { $('bar').style.transform = `scaleX(${Math.min(.98, Math.max(+$('bar').dataset.v || 0, r * Math.min(1, p.loaded / 90)))})`; $('bar').dataset.v = Math.min(.98, r * Math.min(1, p.loaded / 90)); $('load').textContent = `横浜の街を読み込んでいます　建物 ${blds.toLocaleString()}棟`; if (still > 1.2 || shownAt > 45 && blds > 1500) { app.ready = true; $('bar').style.transform = 'scaleX(1)'; $('go').disabled = false; $('go').textContent = '搭乗する'; $('load').textContent = `準備ができました　建物 ${blds.toLocaleString()}棟`; } }
  } else script(t);
  audio.update(t, { speed: heli.speed, headset: hs, paused: app.paused || document.hidden || app.state === 'title', fade: app.fade });
}
Object.assign(app, { tiles, camera, cabin, look, heli, Uni, composer, renderer, shared, script, water, clouds, audio, settlePad });
Object.defineProperties(app, { atmo: { get: () => atmo }, mask: { get: () => mask }, blds: { get: () => blds } });
if (!q$.has('manual')) requestAnimationFrame(loop); else app.manual = true;
