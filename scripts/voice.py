"""機長の日本語音声・字幕・発話の強さを同時に更新するオフライン用ツール。"""
import argparse
import base64
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
ASSET = ROOT / 'src' / 'assets' / 'guide.json'
LINES = Path(__file__).with_name('lines.json')


def lips(samples):
    # 24 kHz の波形を毎秒30コマに分ける。音の強さから顎の開き、
    # 母音の低い共鳴と高い共鳴の比から唇をすぼめる程度を推定する。
    frames = np.pad(samples, (0, -len(samples) % 800)).reshape(-1, 800)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    movement = np.convolve(np.sqrt(rms), [.15, .7, .15], 'same') * 1.8
    spectrum = np.abs(np.fft.rfft(frames * np.hanning(800)))
    low = spectrum[:, 24:45].max(axis=1)
    high = spectrum[:, 52:89].max(axis=1)
    ratio = low / (low + high + .002)
    rounded = np.clip((ratio - .55) * 2.8, 0, 1) * np.clip(rms * 19, 0, 1)
    rounded = np.convolve(rounded, [.1, .2, .4, .2, .1], 'same')

    def encode(values):
        data = (np.clip(values, 0, 1) * 255).round().astype('u1')
        return base64.b64encode(data).decode('ascii')

    return {'mouth': encode(movement), 'rounding': encode(rounded)}


def decode(mp3):
    return np.frombuffer(subprocess.check_output([
        'ffmpeg', '-v', 'error', '-nostdin', '-i', mp3, '-f', 'f32le', '-',
    ]), '<f4')


def pack(audio, title, bitrate='64k'):
    import soundfile as sf
    # 台詞ごとの音量差を小さくし、同梱する MP3 から口の動きを求める。
    with tempfile.TemporaryDirectory() as tmp:
        wav, mp3 = Path(tmp, 'voice.wav'), Path(tmp, 'voice.mp3')
        sf.write(wav, audio, 24000)
        subprocess.run([
            'ffmpeg', '-v', 'error', '-nostdin', '-i', wav,
            '-af', 'highpass=f=95,acompressor=threshold=.14:ratio=2.2:attack=9:release=120,'
                   'loudnorm=I=-16:TP=-2.5:LRA=7',
            '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', bitrate, mp3,
        ], check=True)
        encoded = mp3.read_bytes()
        samples = decode(mp3)
    return {
        'text': title, 'seconds': round(len(samples) / 24000, 4),
        **lips(samples),
        'mp3': base64.b64encode(encoded).decode('ascii'),
    }


def main():
    import onnxruntime as ort
    from misaki.ja import JAG2P
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path, help='Kokoro v1.0 のモデルディレクトリ')
    parser.add_argument('keys', nargs='*', help='変更する台詞のキー。省略時は全てを生成')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--streets', action='store_true', help='周遊便の地元の案内を読み上げる音声を作成')
    mode.add_argument('--cities', action='store_true', help='全国の地名を読み上げる音声を作成')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.streets:
        from streets import scripts
        asset = ASSET.with_name('streets.json')
        source = scripts()
    elif args.cities:
        asset = ASSET.with_name('cities.json')
        areas = json.loads((ROOT/'src/areas.json').read_text())
        readings = json.loads((ROOT/'src/readings.json').read_text())
        wards = json.loads((ROOT/'src/wardReadings.json').read_text())
        source = {}
        for code,a in areas.items():
            name = a['city'].replace('（テスト）','') + a['ward']
            reading = readings[a['cityCode']] + (wards[a['ward']] if a['ward'] else '')
            kana = ''.join(chr(ord(c)+96) if 'ぁ' <= c <= 'ん' else c for c in reading)
            source['city'+code] = {'text': name+'の上空です。', 'reading':kana+'の、上空です。',
                                   'bitrate':'40k' if a['ward'] else '48k'}
    else:
        asset = ASSET
        source = json.loads(LINES.read_text(encoding='utf-8'))
    if args.output is None:
        args.output = asset
    unknown = set(args.keys) - set(source)
    if unknown:
        parser.error('未登録の台詞 ' + ', '.join(unknown))
    previous = json.loads(asset.read_text(encoding='utf-8')) if args.keys and asset.exists() else {}
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.log_severity_level = 3
    model = ort.InferenceSession(str(args.model / 'kokoro.onnx'), sess_options=options,
                                 providers=['CPUExecutionProvider'])
    vocab = json.loads((args.model / 'config.json').read_text(encoding='utf-8'))['vocab']
    styles = np.fromfile(args.model / 'jm_kumo.bin', dtype='<f4').reshape(-1, 256)
    phonemes = JAG2P()
    result = {}
    for key, line in source.items():
        if key in previous and key not in args.keys and previous[key]['text'] == line['text']:
            result[key] = previous[key]
            continue
        reading = phonemes(line.get('reading', line['text']))[0]
        tokens = [vocab[c] for c in reading]
        if not 0 < len(tokens) < len(styles):
            raise ValueError('音素数を確認してください ' + key)
        audio = model.run(None, {
            'input_ids': np.array([[0] + tokens + [0]], dtype=np.int64),
            'style': styles[len(tokens)][None, :], 'speed': np.array([.96], np.float32),
        })[0].ravel()
        keep = np.where(abs(audio) > max(abs(audio)) * .012)[0]
        if not len(keep) or not np.isfinite(audio).all():
            raise ValueError('音声の生成に失敗 ' + key)
        audio = audio[max(0, keep[0] - 1900):keep[-1] + 3400]
        audio[:144] *= np.linspace(0, 1, 144)
        audio[-600:] *= np.linspace(1, 0, 600)
        result[key] = pack(audio * .92 / max(abs(audio)), line['text'], line.get('bitrate','64k'))
        print(key, result[key]['seconds'], reading)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    main()
