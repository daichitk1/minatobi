"""Decode a complete MP4 and match the captain's voice to each of the burned-in cues."""
import base64
import json
from pathlib import Path
import re
import struct
import subprocess
import sys

import numpy as np
from scipy import signal


def atoms(video):
    with video.open('rb') as mp4:
        while header := mp4.read(8):
            size, kind = struct.unpack('>I4s', header)
            yield kind.decode('ascii')
            if not size:
                break
            if size == 1:
                size = struct.unpack('>Q', mp4.read(8))[0] - 8
            assert size >= 8
            mp4.seek(size - 8, 1)


def run(*args, data=None):
    return subprocess.check_output([*args], input=data)


def check_metadata(video, meta):
    result = json.loads(run('ffprobe', '-v', 'error', '-show_streams', '-of', 'json', video))
    v, a = result['streams']
    fps, seconds = meta['fps'], meta['seconds']
    assert v['codec_name'] == 'h264' and v['pix_fmt'] == 'yuv420p' and v['color_space'] == 'bt709'
    assert [v['width'], v['height']] in [[meta['width'], meta['height']], [1280, 720]]
    assert v['avg_frame_rate'] == f'{fps}/1' and int(v['nb_frames']) == round(fps * seconds)
    assert a['codec_name'] == 'aac' and a['channels'] == 2 and a['sample_rate'] == '48000'
    assert all(abs(float(s['duration']) - seconds) < .01 and float(s['start_time']) == 0 for s in [v, a])
    tags = list(atoms(video))
    assert tags.index('moov') < tags.index('mdat')
    print(video.name, f"{video.stat().st_size / 1e6:.2f} MB", f"{v['width']}×{v['height']}",
          fps, 'fps', seconds, 's', 'AAC 48 kHz stereo, fast start')


def check_frames(video, meta):
    width, height = 480, 270
    fps, seconds = meta['fps'], meta['seconds']
    args = ['ffmpeg', '-v', 'error', '-xerror', '-nostdin', '-threads', '4', '-i', video, '-an',
            '-vf', f'scale={width}:{height}:flags=area,format=gray', '-f', 'rawvideo', '-']
    values = []
    previous = None
    with subprocess.Popen(args, stdout=subprocess.PIPE) as decoder:
        while data := decoder.stdout.read(width * height):
            frame = np.frombuffer(data, dtype='u1').reshape(height, width)
            credit = np.percentile(frame[-8:, 44:-44], 97)
            scene = frame[:-11].astype('f')
            motion = np.abs(scene - previous).mean() if previous is not None else 0
            values.append((credit, scene.mean(), scene.std(), motion))
            previous = scene
        assert decoder.wait() == 0
    assert len(values) == round(seconds * fps)
    t = np.arange(len(values)) / fps
    credits, luma, contrast, motion = np.array(values).T
    middle = (t > 1.35) & (t < seconds - 1.5)
    # The source credit stays visible during the two intentional fades.
    print('frames', len(values), 'min. credit luma', round(credits.min(), 1),
          'scene luma', np.round(np.percentile(luma[middle], [0, 50, 100]), 1),
          'motion', np.round(np.percentile(motion[middle], [0, 50, 99, 100]), 3))
    assert credits.min() > 60 and luma[0] < 12 and luma[-1] < 12
    dark = np.flatnonzero(middle & ((luma < 12) | (contrast < 3)))
    assert not len(dark), ('dark frames', dark[:8])
    frozen = np.flatnonzero(middle & (motion < .02))
    assert not len(frozen), ('frozen frames', frozen[:8])
    # Report hard cuts separately from continuous motion along the route.
    cuts = {round(c['start'] * fps) for c in meta.get('scenes', [])}
    peaks = [int(i) for i in np.argsort(-motion) if i not in cuts][:5]
    print('largest changes outside cuts (s)', [(round(i/fps, 2), round(motion[i], 2)) for i in peaks])


def check_sound(video, meta, folder):
    seconds = meta['seconds']
    audio = run('ffmpeg', '-v', 'error', '-xerror', '-i', video, '-vn', '-f', 'f32le', '-')
    stereo = np.frombuffer(audio, dtype='<f4').reshape(-1, 2)
    assert 0 <= len(stereo) - round(seconds * 48000) <= 1024 and np.isfinite(stereo).all()
    peak = np.abs(stereo).max()
    assert 0 < peak < 1
    rms = np.sqrt((stereo[:int(seconds * 48000)].reshape(-1, 4800, 2)**2).mean(axis=(1, 2)))
    assert min(rms[6:-16]) > .0002 and rms[-1] < .01 * rms[-16]
    print('audio peak', round(20 * np.log10(peak), 2), 'dBFS')
    # Compare the decoded speech band with the bundled MP3, allowing for codec delay.
    rate = 16000
    sos = signal.butter(3, [300, 4300], 'bandpass', fs=rate, output='sos')
    speech = signal.sosfilt(sos, signal.resample_poly(stereo.mean(axis=1), 1, 3))
    assets = Path(__file__).resolve().parents[1] / 'src/assets'
    lines = json.loads((assets / 'guide.json').read_text())
    if meta.get('route') or meta.get('japan'):
        for source in ['cities.json','streets.json']:
            lines.update(json.loads((assets / source).read_text()))
    samples = {v['text']: (key, v['mp3']) for key, v in lines.items()}
    subs = (folder / 'movie.ass').read_text()
    captions = re.findall(r'^Dialogue: 4,([0-9:.]+),[^,]+,Cap,.*?機長「(.+?)」', subs, re.M)
    assert captions
    for stamp, text in captions:
        h, m, s = map(float, stamp.split(':'))
        start = round((h * 3600 + m * 60 + s) * rate)
        key, mp3 = samples[text]
        data = run('ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', str(rate),
                   '-f', 'f32le', '-', data=base64.b64decode(mp3))
        ref = signal.sosfilt(sos, np.frombuffer(data, dtype='<f4'))
        radius = rate // 6
        window = speech[start-radius:start+len(ref)+radius]
        corr = signal.correlate(window, ref, mode='valid', method='fft')
        best = int(corr.argmax())
        lag = (best - radius) / rate
        score = corr[best] / (np.linalg.norm(ref) * np.linalg.norm(window[best:best+len(ref)]))
        print(f'  {stamp} {key:12s} {score:.3f} lag {lag*1000:+.1f} ms')
        assert score > .65 and abs(lag) < .09, ('voice/caption mismatch', key)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit('Usage: python3 test/movie-check.py shots/movie video.mp4 [video-720p.mp4]')
    root = Path(sys.argv[1])
    metadata = json.loads((root / 'render.json').read_text())
    for file in map(Path, sys.argv[2:]):
        check_metadata(file, metadata)
        check_frames(file, metadata)
        check_sound(file, metadata, root)
        print('PASS')
