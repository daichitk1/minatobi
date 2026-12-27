// PLATEAU は同じ tileset の中でも WebP・JPEG などが混在する。
// デコード前に寸法を調べ、必要な解像度の ImageBitmap だけを GPU に送る。
export function imageSize(bytes) {
  if (bytes.length < 10) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0) === 0xffd8) {
    let i = 2;
    while (i + 3 < bytes.length && bytes[i] === 0xff) {
      while (i < bytes.length && bytes[i] === 0xff) i++;
      const marker = bytes[i++];
      if (marker === 0xda || marker === 0xd9 || i + 2 > bytes.length) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(i);
      if (length < 2 || i + length > bytes.length) break;
      // ベースライン、プログレッシブ、その他の SOF。DHT・JPG・DAC は除く。
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker) && length >= 8)
        return [view.getUint16(i + 5), view.getUint16(i + 3)];
      i += length;
    }
    return null;
  }
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(12) === 0x49484452)
    return [view.getUint32(16), view.getUint32(20)];
  if (bytes.length < 30 || view.getUint32(8) !== 0x57454250) return null;
  const kind = String.fromCharCode(...bytes.subarray(12,16));
  if (kind === 'VP8X') return [1 + (view.getUint32(24,true) & 0xffffff), 1 + (view.getUint32(26,true) >>> 8)];
  if (kind === 'VP8 ') return [view.getUint16(26,true) & 0x3fff, view.getUint16(28,true) & 0x3fff];
  if (kind === 'VP8L') {
    const b = view.getUint32(21,true);
    return [1 + (b & 0x3fff), 1 + ((b >>> 14) & 0x3fff)];
  }
  return null;
}
