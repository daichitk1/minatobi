import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageSize } from '../src/imageSize.js';

// 上野の一部の GLB に含まれる JPEG。大きな APP セグメントと可変長のマーカーを考慮。
const jpeg=Buffer.concat([
  Buffer.from('ffd8ffe10024','hex'),Buffer.alloc(34),
  Buffer.from('ffffc2001108132a100003011100021100031100ffd9','hex'),
]);
assert.deepEqual(imageSize(jpeg),[4096,4906]);
const baseline=Buffer.from(jpeg);
baseline[42]=0xc0;
assert.deepEqual(imageSize(baseline),[4096,4906]);
for(let length=0;length<59;length++){
  for(const marker of [jpeg,Buffer.alloc(59,0xff)]) assert.equal(imageSize(marker.subarray(0,length)),null);
}
const png=readFileSync(new URL('../src/assets/coast.png',import.meta.url));
assert.deepEqual(imageSize(png),[png.readUInt32BE(16),png.readUInt32BE(20)]);
for (const city of ['tokyo','sumida','sapporo','osaka','fukuoka','kyoto','harbor']) {
  const [width,height]=imageSize(readFileSync(new URL('../src/assets/'+city+'.webp',import.meta.url)));
  assert.ok(width>=800 && height>=450 && width>height,city);
}
const webp=Buffer.alloc(30);
webp.write('WEBPVP8X',8);
webp.writeUIntLE(2047,24,3);
webp.writeUIntLE(2999,27,3);
assert.deepEqual(imageSize(webp),[2048,3000]);
webp.write('VP8L',12);
webp.writeUInt32LE(679 + (459 << 14),21);
assert.deepEqual(imageSize(webp),[680,460]);
console.log('JPEG、WebP、PNG の寸法と不完全なヘッダーを確認');
