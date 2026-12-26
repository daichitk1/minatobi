import guideLines from './assets/guide.json' with { type: 'json' };

import cityLines from './assets/cities.json' with { type: 'json' };

const lines = {...guideLines,...cityLines};
// 音声、口の動き、字幕、動画の字幕が同じ時刻を参照する。
const narration = {
  city: [[53, 'bay'], [78.5, 'skyline'], [91.2, 'ferris'], [101, 'window']],
  park: [[58, 'bay'], [94, 'parkview'], [110.8, 'pier'], [132.5, 'red'], [149, 'ferris'], [158.5,'window']],
  bridge: [[56, 'bay'], [74, 'bridgeview'], [100.4, 'cross'], [122, 'turn'], [153, 'skyline'], [196.5, 'pier'], [213, 'tower'], [219.5,'window']],
};
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
export const voiceURL = cue => 'data:audio/mpeg;base64,' + lines[cue.key].mp3;
export function guideFor(plan, time, weather) {
  const { T, id } = plan;
  const greeting = time === 'morning' ? 'morning' : time === 'night' ? 'evening' : 'day';
  const condition = weather === 'clear' ? { morning: 'sunrise', day: 'noon', dusk: 'dusk', night: 'night' }[time] : weather;
  const sky = plan.region ? ({noon:'bright',night:'lights',rain:'wet',cloudy:'hazy'}[condition] || condition) : condition;
  const area = plan.region ? [[31, 'city'+plan.areaCode]] : [];
  const guided = plan.targets?.length === 2;
  const middle = plan.region ? [[51,'left'],[67,guided ? plan.region : 'pattern'],
    [T.end*.50,'turning'], [T.end*.68,guided ? plan.region+'_return' : 'overlook'], [T.end-48,'late']] : narration[id];
  return [[3.74, greeting], [7.32, 'headset'], [12.26, 'lift'], [22.6, plan.region ? 'round' : id], ...area, [38.4, sky],
    ...middle, [T.end - 35, 'home'], [T.end - 16.4, 'land'], [T.touchdown + 1.4, 'thanks']]
    .map(([start, key]) => {
      const l = lines[key];
      return { start, end: start + l.seconds, key, text: l.text,
        mouth: bytes(l.mouth), rounding: bytes(l.rounding) };
    });
}
export const speaking = (guide, t) => guide.find(c => t >= c.start && t < c.end);
function sample(guide, t, key) {
  const line = speaking(guide, t);
  if (!line) return 0;
  const i = (t - line.start) * 30, n = Math.floor(i), r = i - n;
  const values = line[key];
  return ((values[n] || 0) * (1 - r) + (values[n + 1] || 0) * r) / 255;
}
export const mouthAt = (guide, t) => sample(guide, t, 'mouth');
export const roundingAt = (guide, t) => sample(guide, t, 'rounding');

// すべての音声は同梱した日本語音源。再生・一時停止・頭出しは飛行時計に同期する。
export class Intercom {
  constructor(context, master) {
    this.c = context;
    this.cache = new Map();
    this.sources = [];
    const radio = context.createBiquadFilter();
    radio.type = 'highpass'; radio.frequency.value = 135; radio.Q.value = .6;
    const lp = context.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6400; lp.Q.value = .65;
    this.gain = context.createGain(); this.gain.gain.value = 0;
    radio.connect(lp); lp.connect(this.gain); this.gain.connect(master);
    this.input = radio;
  }
  async prepare(guide) {
    this.stop();
    this.guide = guide;
    this.loaded = null;
    const clips = await Promise.all(guide.map(({ key }) => {
      if (!this.cache.has(key)) this.cache.set(key, this.c.decodeAudioData(bytes(lines[key].mp3).buffer));
      return this.cache.get(key);
    }));
    if (this.guide === guide) {
      this.loaded = guide;
      this.clips = new Map(guide.map(({key}, i) => [key, clips[i]]));
    }
  }
  stop() {
    for (const s of this.sources) { s.stop(); s.disconnect(); }
    this.sources = [];
    this.anchor = null;
  }
  play(t) {
    const token = this.guide;
    if (!token || this.loaded !== token) return;
    this.stop();
    this.anchor = this.c.currentTime - t;
    for (const { start, end, key } of token) {
      if (end <= t) continue;
      const clip = this.c.createBufferSource();
      clip.buffer = this.clips.get(key);
      clip.connect(this.input);
      clip.start(Math.max(this.c.currentTime, this.anchor + start), Math.max(0, t - start));
      this.sources.push(clip);
    }
  }
  update(t, active, audible) {
    this.gain.gain.setTargetAtTime(audible && active ? .93 : 0, this.c.currentTime, .018);
    if (!active) {
      if (this.anchor !== null) this.stop();
    } else if (this.anchor === null || Math.abs(this.c.currentTime - this.anchor - t) > .25) {
      this.play(t);
    }
  }
}
