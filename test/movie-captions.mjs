// 操作ボタンを映さず、映画用の字幕・暗転と地図データの常時クレジットを重ねる。
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { PLANS, TIMES, WEATHER } from '../src/flight.js';
import { guideFor } from '../src/guide.js';

const folder = path.resolve(process.argv[2] || 'shots/movie');
const { width, height, seconds, plan, time: period, weather, scenes } = JSON.parse(fs.readFileSync(path.join(folder, 'render.json')));
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const credit = html.match(/<footer id="cred">(.*?)<\/footer>/)[1].replace(/<[^>]*>/g, '');
const lines = [`[Script Info]
Title: 港灯　横浜ヘリ遊覧
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes
WrapStyle: 2
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,Noto Serif CJK JP,183,&H00F1F6FC,&H00FFFFFF,&H40140B06,&H880D0905,0,0,0,0,100,100,4,0,1,0,2,4,0,0,0,1
Style: Roman,Noto Sans,27,&H00A4CFFF,&H00FFFFFF,&H30140B06,&H700D0905,0,0,0,0,100,100,6,0,1,0,1,4,0,0,0,1
Style: Place,Noto Sans CJK JP,40,&H00ECF1FA,&H00FFFFFF,&H30140B06,&H800D0905,0,0,0,0,100,100,3,0,1,0,2,4,0,0,0,1
Style: Cap,Noto Sans CJK JP,44,&H00F6F8FD,&H00FFFFFF,&H60100B06,&H99100B06,0,0,0,0,100,100,1,0,1,1,1,5,0,0,0,1
Style: Credit,Noto Sans CJK JP,21,&H08E3E8EE,&H00FFFFFF,&H700F0906,&H900F0906,0,0,0,0,100,100,0,0,1,0,1,5,0,0,0,1
Style: Shape,Noto Sans,24,&H000F0906,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`];
function time(t) {
  const cs=Math.round(t*100);
  return '0:' + String(Math.floor(cs / 6000)).padStart(2,'0') + ':' + ((cs % 6000)/100).toFixed(2).padStart(5,'0');
}
function event(layer, a, b, style, text) {
  lines.push(`Dialogue: ${layer},${time(a)},${time(b)},${style},,0,0,0,,${text}`);
}
const raw = String.raw;
function box(layer, a, b, x, y, w, h, color, alpha, fade = '') {
  event(layer, a, b, 'Shape', raw`{\pos(${x},${y})\1c&H${color}&\1a&H${alpha}&${fade}\p1}m 0 0 l ${w} 0 ${w} ${h} 0 ${h} 0 0`);
}
for (const [start, end, fi, fo] of [[0, 1.30, 0, 1300], [seconds - 1.45, seconds + .10, 1400, 0]]) {
  box(0, start, end, 0, 0, width, height, '0A0604', '00', raw`\fad(${fi},${fo})`);
}
const opening = raw`\fad(650,600)`;
event(2, .40, 3.57, 'Title', raw`{\pos(100,733)\blur0.5${opening}}港灯`);
box(2, .63, 3.57, 109, 824, 54, 2, '80BFFF', '00', opening);
event(2, .63, 3.57, 'Roman', raw`{\pos(182,825)${opening}}MINATOBI`);
event(2, .78, 3.57, 'Place', raw`{\pos(106,887)${opening}}横浜ヘリ遊覧　／　${scenes ? '3つの遊覧プラン' : PLANS[plan].name}`);
const clips = scenes || [{plan, time:period, weather, start:0, from:0, to:seconds}];
const caps = [];
for(const [i,clip] of clips.entries()){
  const {plan:id,time:when,weather:wx,from,to,start:at}=clip;
  for(const cue of guideFor(PLANS[id],when,wx)){
    if(cue.start<from || cue.end>to) continue;
    caps.push([at+cue.start-from,at+cue.end-from+.08,'機長「'+cue.text+'」']);
  }
  if(!scenes || i<2 || (i!==clips.length-1 && clips[i-1].plan===id && clips[i-1].time===when))continue;
  const title=i===clips.length-1 ? '臨港パーク　／　着陸' :
    PLANS[id].name+'　／　'+TIMES[when].name+'・'+WEATHER[wx].name;
  const a=at+.05,b=Math.min(at+4.1,at+to-from-.06),fade=raw`\fad(250,250)`;
  box(2,a,b,65,58,56+title.length*31,72,'100906','50',fade);
  box(3,a,b,65,58,5,72,'80BFFF','00',fade);
  event(4,a,b,'Place',raw`{\pos(91,94)${fade}}${title}`);
}
for (const [a, b, text] of caps) {
  const fade = raw`\fad(120,180)`;
  const w = Math.ceil(Array.from(text).reduce((n, x) => n + (x.charCodeAt(0) > 127 ? 32 : 16), 50) / 2) * 2;
  box(3, a, b, (width - w) / 2, 905, w, 66, '100906', '63', fade);
  event(4, a, b, 'Cap', raw`{\pos(960,937)${fade}}${text}`);
}
box(6, 0, seconds, 0, height - 38, width, 38, '0F0906', '59');
event(7, 0, seconds, 'Credit', raw`{\pos(960,1060)}${credit}`);
fs.writeFileSync(path.join(folder, 'movie.ass'), lines.join('\n') + '\n');

// ヘッドセット装着時の周辺減光。サイトの #cups の楕円グラデーションと同じ大きさ。
const shade = new PNG({ width, height });
for (let y = 0; y < height; ++y) for (let x = 0; x < width; ++x) {
  const d = Math.hypot((x / width - .5) / .58, (y / height - .52) / .76);
  shade.data[(y * width + x) * 4 + 3] = Math.round(235 * Math.max(0, Math.min(1, (d - .52) / .48)));
}
fs.writeFileSync(path.join(folder, 'headset.png'), PNG.sync.write(shade));
