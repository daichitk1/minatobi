import { MathUtils } from 'three';
import { Intercom, speaking } from './guide.js';
import { PLANS } from './flight.js';
const { smoothstep: ss, lerp } = MathUtils;

// 録音素材は使わず、羽根の風切り・タービン・風をその場で合成する
export class HeliAudio {
  constructor() { this.on = false; this.muted = false; this.set = null; }
  start() {
    if (this.on) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.c = new AC(); this.on = true; const sr = c.sampleRate;
    const loop = (sec, f) => { const b = c.createBuffer(2, sec * sr | 0, sr); for (let ch = 0; ch < 2; ch++) f(b.getChannelData(ch), ch); const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.start(); return s; };
    const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filt = (type, f, q, to) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
    this.master = gain(0, c.destination); const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3.5; comp.connect(this.master);
    // ヘッドセットのこもり: 2段の低域通過 + 低域の持ち上げ
    this.lp2 = filt('lowpass', 9000, .5, comp); this.lp1 = filt('lowpass', 9000, .6, this.lp2); this.cab = filt('peaking', 160, .8, this.lp1); this.cab.gain.value = 0;
    // 主ローター: 1周3枚、毎秒約6.5回転
    this.rotor = loop(2, (d, ch) => {
      const n = d.length, hits = 39, seg = n / hits; let lo = 0, br = 0;
      for (let i = 0; i < n; i++) {
        const k = i / seg, h = Math.floor(k), f = (k - h) * seg / sr, amp = 1 + .16 * Math.sin(h % 3 * 2.1) + .05 * Math.sin(h * 1.7);
        const w = Math.random() * 2 - 1; lo += (w - lo) * .035; br += (w - br) * .22;
        const env = Math.exp(-f * 46), env2 = Math.exp(-f * 120);
        d[i] = amp * (env * (Math.sin(6.283 * 58 * f + ch * .1) * .62 + Math.sin(6.283 * 97 * f) * .26) + lo * 1.7 * env + br * .32 * env2) + lo * .35;
      }
      for (let i = 0; i < 400; i++) { const a = i / 400; d[i] = d[i] * a + d[n - 400 + i] * (1 - a) * .0; }
    });
    this.rg = gain(.0, this.cab); this.rotor.connect(this.rg);
    // 尾部ローターとギアの唸り
    this.tones = [[118, .05, 'sawtooth'], [236, .022, 'triangle'], [1180, .010, 'sine'], [2365, .012, 'sine'], [3540, .006, 'sine']].map(([f, g, type]) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const gg = gain(g, this.cab); this.tg = this.tg || []; this.tg.push([gg, g]); o.connect(gg); o.start(); o.f0 = f; return o; });
    const nz = loop(3, d => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.jet = gain(0, this.cab); nz.connect(filt('bandpass', 2300, 1.6, this.jet));
    this.wind = gain(0, this.cab); this.wf = filt('bandpass', 420, .5, this.wind); nz.connect(this.wf);
    this.rumble = gain(0, this.cab); nz.connect(filt('lowpass', 90, .7, this.rumble));
    // 機内通話の「サー」
    this.ic = gain(0, comp); nz.connect(filt('bandpass', 1500, 1.1, this.ic));
    this.fx = comp; this.nz = nz;
    this.rain = gain(0, this.cab); nz.connect(filt('bandpass', 3700, .72, this.rain));
    this.intercom = new Intercom(c, c.destination);
  }
  burst(f, dur, vol, type = 'bandpass', q = 1) { if (!this.on) return; const c = this.c, g = c.createGain(), b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; this.nz.connect(b); b.connect(g); g.connect(this.fx); const t = c.currentTime; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0004, t + dur); setTimeout(() => { b.disconnect(); }, dur * 1000 + 100); }
  beep(f, dur, vol) { if (!this.on) return; const c = this.c, o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; o.connect(g); g.connect(this.fx); const t = c.currentTime; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0003, t + dur); o.start(); o.stop(t + dur); }
  doorThud() { this.burst(110, .28, 1.5, 'lowpass', .8); this.burst(1900, .05, .35); setTimeout(() => this.burst(2600, .035, .3), 120); }
  headset() { this.burst(700, .22, .28, 'lowpass', .7); setTimeout(() => { this.burst(2400, .03, .25); }, 240); }
  radio() { this.burst(1800, .045, .32, 'bandpass', 3); this.beep(1250, .07, .04); }
  touch() {
    this.burst(90, .44, 1.9, 'lowpass', .72);
    this.burst(370, .22, .23);
    setTimeout(() => this.burst(165, .27, .75, 'lowpass'), 85);
  }
  silence() {
    if (!this.on) return;
    this.master.gain.setTargetAtTime(0, this.c.currentTime, .035);
    this.intercom.update(0, false, false);
  }
  update(t, st) {
    const T = st.plan?.T || PLANS.city.T;
    if (!this.on) return; const now = this.c.currentTime, k = .12, set = (p, v) => p.setTargetAtTime(v, now, k);
    const inside = ss(t, T.door, T.seated), door = ss(t, T.doorClose + .8, T.doorClose + 1.05), hs = st.headset;
    const rpm = lerp(.86, 1, ss(t, T.headset, T.lift - .5)) - .25 * ss(t, T.touchdown, T.end);
    const load = ss(t, T.lift - 1, T.lift + 1.5) * (1 - .3 * ss(t, T.cruise, T.cruise + 3)) * (1 - ss(t,T.hover,T.touchdown+.5));
    const cut = Math.exp(lerp(lerp(Math.log(9000), Math.log(4200), inside), Math.log(1900), door)); const f = Math.exp(lerp(Math.log(cut), Math.log(430), hs));
    set(this.lp1.frequency, f); set(this.lp2.frequency, f * 1.25); set(this.cab.gain, lerp(0, 5, door));
    this.rotor.playbackRate.setTargetAtTime(rpm, now, .3); this.tones.forEach(o => o.frequency.setTargetAtTime(o.f0 * rpm, now, .3));
    const dist = t < T.door ? lerp(.55, 1, ss(t, 0, T.door)) : 1;
    set(this.rg.gain, (.62 + .3 * load) * dist); this.tg.forEach(([g, b]) => set(g.gain, b * (1 + load * .5) * dist)); set(this.jet.gain, (.11 + .05 * load) * dist * (1 - .3 * door));
    const v = st.speed / 45; set(this.wind.gain, .05 * inside + v * v * .30); set(this.wf.frequency, 300 + 380 * v); set(this.rumble.gain, .35 * door * (.5 + .7 * load));
    set(this.ic.gain, hs * .012);
    set(this.rain.gain, (st.weather === 'rain' ? .17 : 0) * (1-.6*door));
    const voice = !this.muted && !st.guideOff;
    this.intercom.update(t, !st.paused && t < T.end, voice);
    const duck = voice && speaking(this.intercom.guide || [],t) ? .46 : 1;
    const vol = this.muted || st.paused ? 0 : .75 * duck * (1-ss(t, T.end-1.9, T.end)) * (1 - .52 * hs) * (1 - .18 * door) * (st.fade ?? 1) * ss(t, -.3, 1.2); this.master.gain.setTargetAtTime(vol, now, .08);
  }
}
