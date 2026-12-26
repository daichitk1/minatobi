import { Color, CubeCamera, HalfFloatType, LinearMipmapLinearFilter, LinearFilter, Matrix4, Mesh, NoToneMapping, PerspectiveCamera, PlaneGeometry, Points, Quaternion, Euler, Scene, Vector3, Vector4, WebGLCubeRenderTarget, WebGLRenderer, Data3DTexture, RedFormat, UnsignedByteType, NearestFilter, RepeatWrapping, MathUtils, Raycaster, SRGBColorSpace, DataTexture } from 'three';
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, Pass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { AerialPerspectiveEffect, getECIToECEFRotationMatrix, getMoonDirectionECEF, getSunDirectionECEF, PrecomputedTexturesGenerator, SkyLightProbe, SkyMaterial, StarsGeometry, StarsMaterial, SunDirectionalLight } from '@takram/three-atmosphere';
import { CloudLayers, CloudsEffect, CloudShape, CloudShapeDetail, LocalWeather, Turbulence } from '@takram/three-clouds';
import starsBin from 'virtual:stars';
import { current, regional } from './destinations.js';
import { ORIGIN, PAD, QUALITY, SEA_Y } from './config.js';
import { ecefToWorld, worldToECEF, toLocal, drop } from './geo.js';
import { createBuildingSystem } from './buildings.js';
import { groundMaterial, loadWaterMask } from './ground.js';
import { Water } from './water.js';
import { createPad, createWheel } from './extras.js';
import { createCabin } from './cabin.js';
import { createTiles } from './tiles.js';
import { HeliAudio } from './audio.js';
import { BASE_TIME, PLANS, TIMES, WEATHER, clock, eye, gaze, makePose, noise, pose } from './flight.js';
import { guideFor, speaking, mouthAt, roundingAt } from './guide.js';
import { interfaceFor } from './ui.js';
import { weatherEffect } from './weather.js';

const { smoothstep: ss, lerp, clamp } = MathUtils, D = Math.PI / 180, $ = id => document.getElementById(id), q$ = new URLSearchParams(location.search);
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const app = window.__heli = { t: -1, state: 'title', ready: false, paused:false, guideOff:false, headset: false, gazeAuto: true };

// ---- 画質 ----
let store = {}; try { store = JSON.parse(localStorage.getItem('heli') || '{}'); } catch { /* 保存できない環境 */ }
function guess() {
  // 小さい端末は画面の密度に対して GPU のメモリが少ない。明示した画質を優先する。
  if (matchMedia('(pointer: coarse)').matches || navigator.deviceMemory<=4) return 'low';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const card = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return /swiftshader|llvmpipe|intel|mali|adreno/i.test(card) ? 'low' : 'medium';
  } catch { return 'low'; }
}
const requestedQuality = q$.get('q') || store?.q;
const qName = Object.hasOwn(QUALITY, requestedQuality) ? requestedQuality : guess();
const Q = QUALITY[qName];
function fail(msg, detail) { app.audio?.silence(); $('fail').hidden = false; $('failMsg').textContent = msg; $('failDetail').textContent = detail || ''; app.state = 'fail'; }

$('reload').onclick=()=>location.reload();
// WebGL 自体が使えない端末でも全国一覧へ戻れるようにする。
$('changeCity').onclick=()=>{
  const u=new URL(location.href);
  u.searchParams.set('city','all');
  location.assign(u);
};
let renderer;
try { renderer = new WebGLRenderer({ canvas: $('view'), antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: q$.has('shot') }); } catch (e) { fail('このブラウザでは3D表示（WebGL2）が使えません。PCのChromeかEdgeで開いてください。', String(e)); throw e; }
renderer.toneMapping = NoToneMapping; renderer.shadowMap.enabled = true; renderer.info.autoReset = false;

// ---- 共有の値 ----
const px = { value: 1 }, amb = { value: new Color() }, sunW = { value: V() }, sunCol = { value: new Color() };
const blank = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
const cubeRT = new WebGLCubeRenderTarget(64, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
const shared = { px, amb, sunW, sunCol, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), uniforms: { uTime: { value: 0 }, uGlow: { value: 0 }, uNight: { value: 0 }, uInvE: { value: 1 }, uCam: { value: V() }, uSkyCube: { value: cubeRT.texture }, uMask: { value: blank }, uMaskXf: { value: new Vector4(0, .5, 0, .5) }, uSeaY: { value: SEA_Y } } };
const Uni = shared.uniforms;
Uni.uFarMask = { value: blank };
Uni.uFarMaskXf = { value: new Vector4(0,.5,0,.5) };
for (const k of ['uWind','uCloud','uRain','uDay','uDeep']) Uni[k]={value:0};

// ---- 場面 ----
const world = new Scene(), camera = new PerspectiveCamera(55, 16 / 9, 1, 200000);
const buildings = createBuildingSystem(shared); world.add(buildings.lights.points);
const wheel = regional ? null : createWheel(shared), pad = createPad(shared,buildings), water = new Water(shared); water.scale = Q.refl; world.add(pad, water.mesh); if (wheel) world.add(wheel);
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
composer.addPass(new RenderPass(world, camera)); composer.addPass(clouds ? new EffectPass(camera, aerial, clouds) : new EffectPass(camera, aerial)); composer.addPass(new EffectPass(camera, weatherEffect(camera, Uni, !!clouds)));
const cabPass = new CabinPass(); composer.addPass(cabPass); composer.addPass(new EffectPass(camera, new Clean())); composer.addPass(new EffectPass(camera, bloom, tone, grade)); composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));

// ---- 地図データ ----
const gmat = groundMaterial(shared); let blds = 0; const failed = new Set();
const waterMask = loadWaterMask();
const tiles = createTiles({ waterMask, quality: Q, renderer, buildings, groundMat: gmat, onMeta: (_, n) => { blds += n; }, onError: (id, e, need) => { failed.add(id); console.warn('読み込み失敗', id, e); if (need) fail('PLATEAUの配信サーバーに接続できませんでした。', 'ファイルをPCに保存し、Chrome か Edge で直接開いてください。会社や学校の回線では接続が止められていることがあります。'); } });
for (const s of tiles.sets) world.add(s.t.group);
let mask = null;
waterMask.then(m => {
  if (!m.ok && !regional) return fail('国土地理院の標高データを取得できませんでした。','回線を確認して、もう一度お試しください。');
  if (m.far) {
    Uni.uFarMask.value=m.far.texture;
    Uni.uFarMaskXf.value.copy(m.far.xf);
  }
  mask = m; Uni.uMask.value = m.texture; Uni.uMaskXf.value.copy(m.xf);
  const p = toLocal(PAD.lon, PAD.lat, 0), h = m.heightAt(p.x, p.z);
  app.maskOk = m.ok;
  if (Number.isFinite(h)) app.padH = h;
}).catch(e=>fail('海岸線を読み込めませんでした。', String(e)));

// ---- 大気 ----
const gen = new PrecomputedTexturesGenerator(renderer); let atmo = false;
gen.update().then(tx => { for (const m of [skyMat, cubeSky, starMat, aerial]) Object.assign(m, tx); if (clouds) Object.assign(clouds, tx); sun.transmittanceTexture = tx.transmittanceTexture; skyLight.irradianceTexture = tx.irradianceTexture; atmo = true; }).catch(e => fail('空の計算に失敗しました。', String(e)));
const sunE = V(), moonE = V(), rot = new Matrix4(), up = V(0, 1, 0), tmp = V(), tmpC = V();
const EXPO = [[30, 1.87], [16, 2.75], [9, 3.85], [5, 6], [3, 9], [1.4, 13], [.4, 20], [-.8, 34], [-1.8, 54], [-2.8, 86], [-4, 150], [-5.5, 280], [-7.5, 520], [-10, 800]];
function exposure(a) { if (a >= EXPO[0][0]) return EXPO[0][1]; for (let i = 0; i < EXPO.length - 1; i++) { const p = EXPO[i], q = EXPO[i + 1]; if (a <= p[0] && a >= q[0]) return Math.exp(lerp(Math.log(p[1]), Math.log(q[1]), (p[0] - a) / (p[0] - q[0]))); } return EXPO.at(-1)[1]; }
let lastSky = -1e9; const tmpK = new Color();
function updateSky(ms) {
  const date = new Date(BASE_TIME + ms); getSunDirectionECEF(date, sunE); getMoonDirectionECEF(date, moonE); getECIToECEFRotationMatrix(date, rot);
  sunW.value.copy(sunE).transformDirection(ecefToWorld); const alt = Math.asin(sunW.value.y) / D; app.sunAlt = alt; app.date = date;
  for (const m of [skyMat, cubeSky, starMat, aerial, sun, skyLight, clouds]) if (m) m.sunDirection.copy(sunE); skyMat.moonDirection.copy(moonE); aerial.moonDirection.copy(moonE);
  stars.matrix.copy(ecefToWorld).setPosition(0, 0, 0).multiply(rot); stars.matrixWorld.copy(stars.matrix);
  if (!atmo) return;
  const E = exposure(alt) * lerp(1.22, 1.08, ss(-alt, 0, 4)) * (+q$.get('ev') || 1);
  const n = ss(-alt, -1.6, 3.6), deep = ss(-alt, 4, 12), cloud = Uni.uCloud.value;
  Uni.uDay.value = ss(alt, 1.4, 12); Uni.uDeep.value = deep;
  sun.update(); skyLight.update(); sun.intensity = ss(alt, -.75, .6) * (1 - cloud*.975);
  const coeff = skyLight.sh.coefficients;
  for (let i=0; i<4; ++i) coeff[i].multiplyScalar(1-cloud*.22);
  coeff[0].add(tmp.set(.19, .25, .38).multiplyScalar((deep + cloud*.32) / E));
  skyLight.sh.getIrradianceAt(up, tmp); amb.value.setRGB(Math.max(0, tmp.x), Math.max(0, tmp.y), Math.max(0, tmp.z)); sunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
  renderer.toneMappingExposure = E; Uni.uInvE.value = 1 / E; bloom.luminanceMaterial.threshold = 1.15 / E; bloom.luminanceMaterial.smoothing = .5 / E;
  Uni.uNight.value = n;
  Uni.uGlow.value = (.20 + .72*n + .085*cloud) * (1 - .92*Uni.uDay.value) / E;
  starMat.intensity = ss(-alt, 4.2, 9) * (1-cloud);
  stars.visible = app.starsOn = alt < -4.2 && cloud < 1;
  if (Math.abs(ms - lastSky) > 9000) { lastSky = ms; const p = renderer.toneMapping; cubeCam.update(renderer, cubeScene); renderer.toneMapping = p; }
}

// ---- 機体 ----
const heli = { pos: V(), quat: new Quaternion(), heading: 0, speed: 0, alt: 0, onGround: true }, look = { yaw: 0, pitch: 0, zoom: 0, drag: false }, eyeL = V(), gq = new Quaternion(), ge = new Euler(0, 0, 0, 'YXZ'), inv = new Quaternion();
const preA = new PerspectiveCamera(62, 1.9, 5, 60000), preB = new PerspectiveCamera(70, 1.9, 5, 60000); for (const c of [preA, preB]) c.userData = regional ? { w: 640, h: 350 } : { w: 1280, h: 700 };
const audio = new HeliAudio();
let W = 0, H = 0, hs = 0, lastInst = -1;
const localUp = V(), zAxis=V(0,0,1), headTilt=new Quaternion();
const pr2 = makePose(), preEye = V(), preEuler = new Euler(0,0,0,'YXZ');
function placePre(c,t) {
  pose(t, pr2, app.plan);
  c.position.copy(eye(t,preEye)).applyQuaternion(pr2.quat).add(pr2.pos);
  const [yaw,pitch]=gaze(t,app.plan);
  c.quaternion.setFromEuler(preEuler.set(pitch,-yaw,0)).premultiply(pr2.quat);
  c.updateMatrixWorld();
}
function frame(t, dt) {
  const {plan}=app, {T}=plan, f=t;
  pose(f, heli,plan);
  heli.pos.y += padLift*(1-ss(heli.abovePad,5,75));
  heli.alt=heli.pos.y-SEA_Y;
  Uni.uWind.value=heli.speed/48;
  eye(f, eyeL); let [gy, gp] = gaze(f, plan);
  if (app.gazeAuto) { look.yaw = gy; look.pitch = gp; }
  const inside = ss(f, T.door, T.seated), vib = inside * (.48+.56*heli.airborne) * (1 - ss(f,T.touchdown,T.end)), rt = app.time;
  const yaw = look.yaw + noise(rt * .7, 11) * .006 * inside, pit = look.pitch + noise(rt * .6, 17) * .005 * inside;
  // 主ローター由来の細かい揺れ（毎秒約20回）と、ゆったりした揺れ
  // 左窓から見下ろす時は、少し左に寄って窓枠をよける。
  const lean=ss(-yaw, 18*D, 48*D)*inside;
  const bridge=plan.id==='bridge' && app.gazeAuto && app.state==='fly';
  const front=bridge ? ss(f,55,68)*(1-ss(f,80,86)) : 0;
  const side=bridge ? ss(f,84,93)*(1-ss(f,94,103)) : 0;
  eyeL.x += .052*Math.sin(yaw)*inside + .058*front - Math.max(.139*lean,.111*side);
  eyeL.z += .115*Math.max(lean,.81*side)-.05*front;
  eyeL.y += .038*lean;   // 見る方へ少し身を乗り出す
  eyeL.z += -.05 * Math.cos(yaw) * inside; eyeL.y += Math.sin(rt * 124) * .00075 * vib + noise(rt * 9, 3) * .0011 * vib; eyeL.x += Math.sin(rt * 121 + 1) * .0005 * vib;
  const touch = rt - T.touchdown;
  if (touch >= 0 && touch < 1.1) eyeL.y -= .022 * Math.sin(touch*24) * Math.exp(-touch*5.7);
  gq.setFromEuler(ge.set(pit + Math.sin(rt * 126) * .00028 * vib, -yaw, noise(rt * .5, 23) * .004 * inside));

  // 旋回時は機体が傾く一方、乗客の頭は自然に水平を保とうとする。
  if(heli.airborne && Math.abs(pit)<1.3){
    localUp.copy(up).applyQuaternion(inv.copy(heli.quat).multiply(gq).invert());
    const counter=clamp(-Math.atan2(localUp.x,localUp.y),-.42,.42);
    gq.multiply(headTilt.setFromAxisAngle(zAxis,counter*.66*heli.airborne));
  }
  camera.position.copy(eyeL).applyQuaternion(heli.quat).add(heli.pos); camera.quaternion.copy(heli.quat).multiply(gq);
  if (app.state==='title') {
    const [az,pitch] = regional
      ? [Math.atan2(-heli.pos.x,heli.pos.z)/D, -Math.min(26, Math.atan2(current.alt-current.deck+30,current.radius)/D+3)]
      : {city:[288,-8.5],park:[258,-13],bridge:[103,-15]}[plan.id];
    const portrait=ss(1-camera.aspect,0,.46);
    camera.rotation.set(lerp(pitch,-17.5,portrait)*D,(-az+7*portrait)*D,0,'YXZ');
  }
  const agl = Math.max(.4, camera.position.y - (regional ? PAD.y : SEA_Y+3)); camera.near = clamp(agl * .09, .5, 22); camera.fov = cabCam.fov = app.state==='title' ? 49 : 55 - look.zoom; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  cabCam.position.copy(eyeL); cabCam.quaternion.copy(gq); cabCam.updateProjectionMatrix(); cabCam.updateMatrixWorld();
  Uni.uTime.value = rt; Uni.uCam.value.copy(camera.position); updateSky(app.clockMs ?? clock(f,plan,app.choice.time));
  wheel?.userData.tick(rt); pad.userData.shadow.material.uniforms.uA.value = 1 - ss(heli.abovePad, 1, 10); pad.userData.shadow.rotation.y = -heli.heading;
  // 機内
  const open = 1 - ss(f, T.doorClose, T.doorClose + 1.05); cabin.door.rotation.y = -open * 1.22; app.doorOpen = open > .02;
  const cu = cabin.U; cu.uEye.value.copy(eyeL); inv.copy(heli.quat).invert(); cu.uSunB.value.copy(sunW.value).applyQuaternion(inv); cu.uSunC.value.copy(sunCol.value); cu.uAmbC.value.copy(amb.value); cu.uIn.value = ss(f, T.door + 1, T.seated);
  const I = Uni.uInvE.value, n = Uni.uNight.value; cabin.hemi.color.copy(amb.value); cabin.hemi.groundColor.copy(amb.value).multiplyScalar(.18); cabin.hemi.intensity = lerp(1, .85, inside); cabin.hemi.position.copy(up).applyQuaternion(inv);
  cabin.sun.color.copy(sunCol.value).lerp(tmpK.setScalar(Math.max(sunCol.value.r, sunCol.value.g, sunCol.value.b) * .55), .35); cabin.sun.intensity = .42 * ss(app.sunAlt, -.5, .9) * (1 - .97*Uni.uCloud.value); cabin.sun.position.copy(cu.uSunB.value).multiplyScalar(10).add(cabin.sun.target.position); cabin.sun.visible = sunW.value.y > -.012; cabin.glow.intensity = I * (.14 + .22 * n); cabin.dome.intensity = I * (.21 + .14 * (1 - inside)) * (1-ss(f,T.lift,T.lift+2)+ss(f,T.touchdown-1,T.touchdown+1));
  const rpm = 72 + 30*ss(f,9.8,T.lift-.5) - 34*ss(f,T.touchdown,T.end);
  cabin.blade.uniforms.uSpin.value = -rt * 40.8 % 6.2832;
  cabin.captain.animate(t, T, mouthAt(app.guide,t), I, n, roundingAt(app.guide,t));
  if (Math.abs(rt - lastInst) > .08 || app.force) { lastInst = rt; const d = new Date(app.date.getTime() + 9 * 3600e3); ge.setFromQuaternion(heli.quat, 'YXZ'); cabin.inst.draw({ speed: heli.speed, alt: heli.alt, heading: heli.heading, roll: ge.z, pitch: ge.x, rpm, torque: 18 + 60*heli.airborne + noise(rt, 3) * 2, clock: `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`, x: heli.pos.x, z: heli.pos.z, route: plan.route, door: app.doorOpen }); }
  hs += ((app.headset ? 1 : 0) - hs) * Math.min(1, dt * 7); app.hs = hs;
}
let padLift = 0; const ray = new Raycaster();
let padAt = -9;
function settlePad(force) {
  // 横浜は地面に合わせ、屋上ヘリポートは設計高度を保つ。
  if (regional) return;
  if (!force && (app.time - padAt < .7 || app.t > app.plan.T.lift - 3)) return; padAt = app.time;
  const p = pad.position; ray.set(tmp.set(p.x, 300, p.z), tmpC.set(0, -1, 0)); const h = ray.intersectObject(tiles.terrain.group, true)[0];
  if (h) { padLift = clamp(h.point.y - PAD.y, -4, 5); pad.position.y = PAD.y + padLift; }
}

function resize() { const r = Math.min(devicePixelRatio || 1, 2) * Q.pr / (devicePixelRatio > 1.5 ? 1.35 : 1); W = innerWidth; H = innerHeight; renderer.setPixelRatio(+q$.get('pr') || r); renderer.setSize(W, H, false); composer.setSize(W, H, false); const bw = renderer.domElement.width, bh = renderer.domElement.height; camera.aspect = cabCam.aspect = W / H; camera.userData = { w: bw, h: bh }; px.value = bh / 1080; water.setSize(bw, bh); }
addEventListener('resize', () => {
  resize();
  // キャンバスはリサイズで消える。到着後は時計や音を再開せず、最後の景色だけ描き直す。
  if (app.state === 'done') app.render(app.plan.T.end, 0);
});
resize();
$('view').addEventListener('webglcontextlost', e => { e.preventDefault(); fail('GPUのメモリが足りなくなり、表示が止まりました。', '画質を「軽い」にして開き直してください。'); $('failLow').hidden = false; });
$('failLow').onclick = () => { const u = new URL(location.href); u.searchParams.set('q', 'low'); location.href = u; };

// ---- 運航、機内案内、再搭乗 ----
Object.assign(app, { tiles, camera, cabin, look, heli, Uni, composer, renderer, shared, water, clouds, audio, settlePad });
Object.defineProperties(app, { atmo: { get: () => atmo }, mask: { get: () => mask }, blds: { get: () => blds } });
const ui = interfaceFor(app, qName);
let saved = {};
try { saved = JSON.parse(localStorage.getItem('flight') || '{}'); } catch {}
app.manual = q$.has('manual');
app.time = 0;
const valid = (obj,key,fallback) => Object.hasOwn(obj,key) ? key : fallback;
let stable = 0, last = performance.now(), session = 0;
const cues = new Set();

app.select = options => {
  if (app.state !== 'title' || app.starting) return;
  const prev = app.choice || {};
  const c = app.choice = {
    plan: valid(PLANS, options.plan ?? prev.plan, 'city'),
    time: valid(TIMES, options.time ?? prev.time, 'dusk'),
    weather: valid(WEATHER, options.weather ?? prev.weather, 'clear'),
  };
  if (!app.manual) try { localStorage.setItem('flight',JSON.stringify(c)); } catch {}
  app.plan = PLANS[c.plan];
  app.guide = guideFor(app.plan, c.time, c.weather);
  app.preview = regional ? app.plan.T.end*.5 : { city: 89.5, park: 124, bridge: 82 }[c.plan];
  const sky = WEATHER[c.weather];
  Uni.uCloud.value=sky.cloud; Uni.uRain.value=sky.rain;
  if (clouds) clouds.coverage=sky.coverage;
  if (prev.plan !== c.plan) {
    app.ready=false; stable=0; $('go').disabled=true;
    $('poster').classList.remove('live');
    $('goLabel').textContent='準備しています';
  }
  ui.update();
};
app.select(Object.fromEntries(['plan','time','weather'].map(k=>[k,q$.get(k) ?? saved?.[k]])));
cabin.captain.ready.then(()=>{app.captainReady = true;}).catch(e=>fail('機長の3Dモデルを読み込めませんでした。',String(e)));
function cams(t) {
  placePre(preA,app.state==='title'?0:Math.min(t+10,app.plan.T.end));
  // 桟橋側と帰着地点を先読みする。離陸場の高さは飛行中は固定。
  if (regional) {
    placePre(preB, app.state==='title' ? 69 : Math.min(t+25,app.plan.T.end));
    return [camera,preA,preB];
  }
  placePre(preB,app.state==='title' ? 12 : 89.5);
  if (app.state!=='title') {
    pose(89.5,pr2,PLANS.city); preB.position.copy(pr2.pos);
    preB.rotation.set(-11*D,-270*D,0,'YXZ'); preB.updateMatrixWorld();
  }
  return [camera, preA, preB];
}
app.render = (t,dt=0) => {
  frame(t,dt);
  if(!app.manual && app.state==='fly')syncSound();
  tiles.update(cams(t));
  if (!atmo) return;
  cabPass.enabled=app.state!=='title' && !q$.has('nocab');
  water.mesh.visible=sky.visible=stars.visible=pad.visible=false;
  water.renderReflection(renderer,world,camera);
  water.mesh.visible=sky.visible=true; pad.visible=!regional || app.state!=='title'; stars.visible=app.starsOn;
  renderer.info.reset(); composer.render(dt || 1/60);
};
function script(t) {
  const {T}=app.plan;
  function once(key,at,fn) {
    if(t<at || cues.has(key))return;
    cues.add(key); fn();
  }
  once('door',T.doorClose+.95,()=>audio.doorThud());
  once('hs',T.headset,()=>{
    audio.headset();app.headset=true;ui.controls();
  });
  once('touch',T.touchdown,()=>audio.touch());
  for (const cue of app.guide) {
    if(cue.start <= T.headset) continue;
    once(cue.key,cue.start-.12,()=>{if(!app.guideOff && t<cue.start+.2) audio.radio();});
  }
  const headset=clamp((t-T.headset+.35)/1.25,0,1);
  $('fade').style.opacity=1-ss(t,0,1.3);
  $('cups').style.opacity=.92*Math.sin(Math.PI*headset);
  ui.tick(t,speaking(app.guide,t));
}
app.script=script;
function syncSound() {
  const active=app.state==='fly' && !app.paused && !document.hidden;
  audio.update(app.t,{plan:app.plan,speed:heli.speed,headset:hs,paused:!active,weather:app.choice.weather,guideOff:app.guideOff,fade:1});
}
// 初回は機長のテクスチャや機内の影の準備に時間がかかる。
// 時計を始める前に 0 秒の映像を描き、GPU 完了をイベントループを塞がずに待つ。
const nextFrame = () => new Promise(resolve=>requestAnimationFrame(resolve));
async function warmDeparture(run) {
  await nextFrame();
  if (run!==session || app.state==='fail') return;
  settlePad(true);
  app.render(0, 1/60);
  const gl=renderer.getContext();
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!fence) return;
  gl.flush();
  try {
    while(run===session && !gl.isContextLost() &&
      gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED) await nextFrame();
  } finally {
    gl.deleteSync(fence);
  }
}

async function prepareSound() {
  try {
    audio.start();
    if(audio.on) {
      await audio.c.resume();
      await audio.intercom.prepare(app.guide);
    }
  } catch(e) {
    console.warn('音声の準備に失敗',String(e));
    app.voiceError=true;
  }
}
app.start=async()=>{
  if(!app.ready || !['title','done'].includes(app.state) || app.starting) return;
  ui.stopSample();
  const run=++session;
  const label=app.state==='done' ? $('again').querySelector('span') : $('goLabel');
  const original=label.textContent;
  label.textContent='機内を準備しています';
  app.starting=true;app.voiceError=false;
  $('go').disabled=$('again').disabled=true;
  $('fade').style.opacity='1';
  cues.clear(); hs=0; app.headset=false;
  app.paused=false;app.t=app.time=0;app.gazeAuto=true;look.zoom=0;
  app.state='boarding';padAt=-9;lastInst=-1;
  try {
    await Promise.all([prepareSound(),warmDeparture(run)]);
  } catch(e) {
    if(run===session)fail('機内の描画を準備できませんでした。',String(e));
  } finally {
    label.textContent=original;
    app.starting=false;
    $('go').disabled=$('again').disabled=false;
  }
  if(run!==session || app.state==='fail')return;
  app.state='fly';
  ui.state();script(0);
  if(app.voiceError || !audio.on)ui.toast('音声を再生できないため、字幕でご案内します');
  last=performance.now();
  syncSound();
};
app.restart=app.start;
app.home=()=>{
  ++session;
  app.state='title'; app.paused=false; app.t=-1; app.time=0;
  app.headset=false; hs=0; app.gazeAuto=true; look.zoom=0;
  padAt=-9; audio.silence(); ui.state();
};
app.pause=paused=>{
  if(app.state!=='fly')return;
  app.paused=paused;last=performance.now();
  ui.controls();syncSound();
};
function finish() {
  app.state='done';app.paused=false;app.headset=false;hs=0;
  audio.silence();ui.state();
}
addEventListener('visibilitychange',()=>{
  last=performance.now();
  if(app.state==='fly')syncSound();
});
function prepareTitle(dt) {
  app.time+=dt;
  const t=app.preview+Math.sin(app.time*.07)*1.8;
  const p=tiles.progress();
  const enough=app.captainReady && (regional ? mask : app.maskOk) && blds>0 && tiles.terrain.stats.visible &&
    tiles.sets.filter(s=>s.need).every(s=>s.t.stats.visible);
  if(!app.ready && (!enough || p.act>6)) {
    // 読み込み待ちに巨大な画面を毎回描かない。
    frame(t,dt);tiles.update(cams(t));settlePad();
  } else {
    app.render(t,dt);settlePad();
    if(enough)$('poster').classList.add('live');
  }
  if(app.ready)return;
  if(app.time>100 && !enough && p.act===0) {
    fail('街の3Dデータを読み込めませんでした。','再読み込みするか、別の街をお試しください。');
    return;
  }
  stable=enough && p.act<=6?stable+dt:0;
  const progress=p.loaded/Math.max(1,p.loaded+p.pending);
  $('bar').style.transform='scaleX('+Math.min(.97,.06+.91*progress*Math.min(1,p.loaded/150))+')';
  const status=(regional ? current.title : '街')+'を読み込み中　'+Math.min(99,Math.round(progress*100))+'%';
  if($('load').textContent!==status)$('load').textContent=status;
  if(stable>.48 && enough) {
    app.ready=true;
    $('bar').style.transform='scaleX(0)';
    $('go').disabled=false;
    $('goLabel').textContent='搭乗する';
    $('load').textContent='自動飛行・日本語ガイド付き';
  }
}
function loop() {
  requestAnimationFrame(loop);
  const now=performance.now();
  const elapsed=Math.max(0,(now-last)*.001), dt=Math.min(.12,elapsed); last=now;
  if(app.state==='fail' || document.hidden)return;
  if(!atmo){
    // 大気の初期計算と同時に、離陸場と選択中の景色を取得する。
    frame(app.preview,dt); tiles.update(cams(app.preview));
    if($('load').textContent!=='空と街を準備中')$('load').textContent='空と街を準備中';
    return;
  }
  if(app.state==='title'){prepareTitle(dt);return;}
  if(app.state!=='fly')return;
  if(!app.paused)app.t=Math.min(app.plan.T.end,app.t+elapsed);
  app.time=app.t;
  if(!app.paused)script(app.t);
  app.render(app.t,app.paused?0:dt);
  settlePad();
  if(app.t>=app.plan.T.end)finish();
}
if(!app.manual)requestAnimationFrame(loop);
