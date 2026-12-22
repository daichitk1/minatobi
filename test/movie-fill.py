"""Complete an adaptive 3D capture using bidirectional optical flow between real frames."""
import argparse
import json
from pathlib import Path

import cv2 as cv
import numpy as np


class Flow:
    def __init__(self, width, height, scale=1/3):
        self.size = width, height
        w, h = self.small = round(width * scale), round(height * scale)
        self.engine = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)
        self.engine.setFinestScale(0)
        self.engine.setVariationalRefinementIterations(3)
        self.grid = self.mesh(w, h)
        self.full = self.mesh(width, height)
        self.upsample = np.array([width / w, height / h], dtype='f')

    @staticmethod
    def mesh(w, h):
        x, y = np.meshgrid(np.arange(w, dtype='f'), np.arange(h, dtype='f'))
        return cv.merge([x, y])

    def gray(self, img):
        small = cv.resize(img, self.small, interpolation=cv.INTER_AREA)
        return cv.cvtColor(small, cv.COLOR_BGR2GRAY)

    def calc(self, left, right):
        a, b = self.gray(left), self.gray(right)
        self.left, self.right = left, right
        self.u = self.engine.calc(a, b, None)
        self.v = self.engine.calc(b, a, None)

    def frame(self, t):
        def lookup(img, coords):
            return cv.remap(img, coords, None, cv.INTER_LINEAR, borderMode=cv.BORDER_REPLICATE)

        # 途中時刻に見える点が前後の画面のどこにあったかを、両方向から求める。
        motion = cv.addWeighted(self.u, 1 - t, self.v, -t, 0)
        from_a = lookup(self.u, self.grid - t * motion)
        from_b = lookup(self.v, self.grid + (1 - t) * motion)
        ma = self.full + cv.resize(from_a * (-t * self.upsample), self.size)
        mb = self.full + cv.resize(from_b * ((t - 1) * self.upsample), self.size)
        return cv.addWeighted(lookup(self.left, ma), 1 - t, lookup(self.right, mb), t, 0)


def expand(folder, until=None):
    info = json.loads((folder / 'render.json').read_text())
    anchors = json.loads((folder / 'keyframes.json').read_text())
    count = info['seconds'] * info['fps']
    assert anchors[0] == 0 and anchors[-1] == count - 1
    assert all(0 < b - a <= 6 for a, b in zip(anchors, anchors[1:]))
    path = lambda frame: folder / 'frames' / f'{frame:05d}.png'
    w, h = info['width'], info['height']
    engine = Flow(w, h, scale=1/3)
    made = 0
    previous = None
    for a, b in zip(anchors, anchors[1:]):
        if until is not None and b > until:
            break
        if not path(a).exists() or not path(b).exists():
            raise FileNotFoundError(f'実フレームが不足しています {a}..{b}')
        missing = [k for k in range(a + 1, b) if not path(k).exists()]
        if not missing:
            continue
        left = previous[1] if previous and previous[0] == a else cv.imread(str(path(a)))
        right = cv.imread(str(path(b)))
        assert left.shape == right.shape == (h, w, 3)
        previous = b, right
        engine.calc(left, right)
        # カットは入れない。機長の顔が大きく映る区間はもともと毎秒30コマで補間の対象外。
        for k in missing:
            frame = engine.frame((k - a) / (b - a))
            tmp = path(k).with_suffix('.tmp.png')
            # Chromium の PNG と同じ RGBA にそろえ、FFmpeg のフィルターの再初期化を防ぐ。
            rgba = cv.cvtColor(frame, cv.COLOR_BGR2BGRA)
            if not cv.imwrite(str(tmp), rgba, [cv.IMWRITE_PNG_COMPRESSION, 1]):
                raise OSError(tmp)
            tmp.replace(path(k))
            made += 1
        if b % (10 * info['fps']) == 0:
            print('補間済み', b, '/', count, flush=True)
    print('追加', made, '枚')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--until', type=int)
    args = parser.parse_args()
    cv.setNumThreads(1)
    expand(args.folder, args.until)
