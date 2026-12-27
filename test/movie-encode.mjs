// 出力先の MP4 は新規作成のみ。映像と音声を同じ飛行時刻で合わせて書き出す。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import './movie-captions.mjs';
import { PLANS, TIMES, WEATHER } from '../src/flight.js';

const folder = path.resolve(process.argv[2] || 'shots/movie');
const { width, height, fps, seconds, plan, time, weather, scenes, japan, route } = JSON.parse(fs.readFileSync(path.join(folder, 'render.json')));
const national=!!(japan || route);
const output = path.resolve(process.argv[3] || path.join(folder, national?'minatobi-japan.mp4':'minatobi-yokohama.mp4'));
const mobile = process.argv.includes('--720p');
const audio = 'cabin.f32le';
if (fs.existsSync(output)) throw new Error('同名のファイルがあります。出力先を変更してください。');
if (fs.statSync(path.join(folder, audio)).size !== seconds * 48000 * 8) throw new Error('音声の長さが不正です');
for (let i = 0; i < fps * seconds; ++i) {
  if (!fs.existsSync(path.join(folder, 'frames', String(i).padStart(5, '0') + '.png'))) throw new Error('フレームの欠落 ' + i);
}

const filter = [
  '[0:v]format=rgb24[view]',
  ...(scenes?[]:[`[1:v]format=rgba,fade=in:st=0:d=0.625:alpha=1,fade=out:st=0.625:d=0.625:alpha=1,setpts=PTS+${PLANS[plan].T.headset-.35}/TB[cups]`]),
  (scenes ? '[view]' : '[view][cups]overlay=format=rgb:eof_action=pass:repeatlast=0,') + 'ass=movie.ass,' +
    'scale=' + (mobile ? '1280:720' : width + ':' + height) + ':out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[film]',
  '[2:a]highpass=f=25,'+(japan?'afade=t=in:st=0:d=0.55,':'')+'afade=t=out:st=' + (seconds-1.55) + ':d=1.55:curve=hsin,volume=2dB,alimiter=limit=0.81:attack=5:release=80:level=0:latency=1[cabin]'
].join(';');
const tmpFile = output + '.part.mp4';
const command = spawnSync('ffmpeg', [
  '-hide_banner', '-n', '-framerate', String(fps), '-start_number', '0', '-i', 'frames/%05d.png',
  '-loop', '1', '-framerate', String(fps), '-t', '1.3', '-i', 'headset.png',
  '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', audio, '-filter_complex', filter, '-map', '[film]', '-map', '[cabin]',
  '-t', String(seconds), '-c:v', 'libx264', '-preset', 'slow', '-crf', mobile ? '21' : scenes ? '18' : '16', '-profile:v', 'high', '-level:v', '4.1',
  '-g', String(fps * 2), '-maxrate', mobile ? '4500k' : scenes ? '12000k' : '30000k', '-bufsize', mobile ? '9000k' : scenes ? '24000k' : '60000k',
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
  '-c:a', 'aac', '-b:a', mobile ? '128k' : '192k', '-ar', '48000', '-movflags', '+faststart',
  '-metadata', 'title=港灯（みなとび） '+(national?'全国':'横浜')+'ヘリ遊覧'+(scenes?.some(s=>s.zoom)?'　建物を間近に':'')+(scenes?' '+seconds+'秒ダイジェスト':''),
  '-metadata', national ? 'comment=港灯の全国遊覧。PLATEAU（国土交通省）と国土地理院のデータを加工した3D映像。機長は架空の人物、音声は合成です。' :
    scenes?'comment=横浜の3つの遊覧プラン。PLATEAU・国土地理院のデータを加工。機長は架空の人物、音声は合成です。':`comment=横浜ヘリ遊覧　${PLANS[plan].name}（${TIMES[time].name}・${WEATHER[weather].name}）。PLATEAU（国土交通省）と国土地理院のデータを加工した3D映像。機長は架空の人物、音声は合成です。`,
  tmpFile
], { cwd: folder, stdio: 'inherit' });
if (command.error) throw command.error;
if (command.status !== 0) throw new Error('ffmpeg による動画の書き出しに失敗しました');
fs.renameSync(tmpFile, output);
console.log(output);
