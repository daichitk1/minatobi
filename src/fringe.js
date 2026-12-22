import { BufferGeometry, CatmullRomCurve3, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3 } from 'three';

// GLB の髪に重ねる前髪。分け目から毛先へのガイド（mm）と束の半幅。
const locks = [
  [19, [-15,144,33], [8,151,81], [46,135,92], [68,100,69], [77,63,33]],
  [17, [-24,142,44], [-2,143,96], [36,119,106], [63,94,80], [73,58,47]],
  [15, [-25,137,74], [-7,129,106], [20,104,111], [46,89,97], [60,66,78]],
  [10, [-24,125,80], [-18,113,103], [1,96,110], [24,82,106], [35,71,101]],
  [6, [-20,122,89], [-19,107,104], [-9,93,109], [4,80,108], [14,66,104]],
  [5, [-16,110,95], [-11,102,106], [7,94,113], [38,87,103], [52,79,86]],
  [16, [-18,141,34], [-43,141,71], [-65,119,70], [-76,87,48], [-78,49,18]],
  [14, [-19,138,38], [-42,133,95], [-62,109,83], [-71,79,62], [-73,54,41]],
  [11, [-19,134,78], [-32,119,102], [-49,98,94], [-59,82,82], [-67,64,65]],
  [6, [-19,119,86], [-26,110,103], [-32,97,106], [-43,86,99], [-51,68,87]],
  [4, [-26,117,92], [-35,110,106], [-51,98,98], [-66,86,77], [-72,68,50]],
];

// 毛流れ方向に細い濃淡を入れる。ミップマップで離れた時のちらつきを抑える。
function strands() {
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const k = .66 + .15 * Math.sin(i * .31) + .18 * Math.cos(i * 23.4 + i*i);
    data.set([k * 230, k * 206, k * 197, 255], i * 4);
  }
  const tex = new DataTexture(data, 256, 1);
  tex.wrapS = RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createFringe() {
  const vertices = [], uv = [], indices = [];
  const origin = new Vector3(0, 51, 0);
  const rows = 18, cols = 20;
  for (const [width, ...path] of locks) {
    const curve = new CatmullRomCurve3(path.map(p => new Vector3(...p)));
    const start = vertices.length / 3;
    const layers = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, center = curve.getPoint(t), along = curve.getTangent(t);
      const across = center.clone().sub(origin).cross(along).normalize();
      const out = along.clone().cross(across);
      const radius = width * Math.pow(Math.sin(Math.PI * (.17 + .83 * t)), .8);
      layers.push({ t, center, across, along, out, radius });
      for (let i = 0; i <= cols; i++) {
        const a = 2 * Math.PI * i / cols;
        const p = center.clone().addScaledVector(along, t ** 3 * (i % 3 - 1) * 1.2).addScaledVector(across, radius * Math.cos(a) + t*t * .3 * Math.sin(width * i))
          .addScaledVector(out, (.33 + .09 * Math.sin(i * 31 + width)) * radius * Math.sin(a));
        vertices.push(...p.multiplyScalar(.001).toArray());
        uv.push(i / cols + .014 * Math.sin(t * 5 + width + a * 3), t);
        if (j === rows || i === cols) continue;
        const k = start + j * (cols + 1) + i, l = k + 1;
        indices.push(k, l, k + cols + 1, k + cols + 1, l, l + cols + 1);
      }
    }
    // 毛束の表面と輪郭に細い毛を重ね、分け目と毛先を不揃いにする。
    for (let strand = 0; strand < 13; strand++) {
      const base = vertices.length / 3, seed = width * 7 + strand * 19.73;
      for (const { t, center, across, along, out, radius } of layers) {
        const a = (strand - .6) / 11 * Math.PI + .24 * Math.sin(t * 5 + seed);
        const spread = radius + t * t * (4 + 4 * Math.sin(seed));
        const p = center.clone().addScaledVector(across, spread * Math.cos(a))
          .addScaledVector(out, (.42 * radius + 1.1) * Math.sin(a))
          .addScaledVector(along, t * t * 7 * Math.cos(4 * seed));
        const k = vertices.length / 3;
        const w = (.9 + .55 * Math.sin(3 * seed)) * (1 - t ** 3);
        for (const sign of [-1, 1]) {
          vertices.push(...p.clone().addScaledVector(across, sign * w).multiplyScalar(.001).toArray());
          uv.push(strand * .071 + sign * .014, t);
        }
        if (k !== base) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return new Mesh(g, new MeshStandardMaterial({ color: 0x211c1b, map: strands(), side: DoubleSide, roughness: .78 }));
}
