// Writes the PWA icons to public/: the app logo, a white dumbbell on seal red.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const SEAL = [0xd6, 0x33, 0x1f];
const WHITE = [255, 255, 255];
// The dumbbell lying flat, on a 512px icon centred on (0, 0): [centre x, width, height, radius].
// The same shapes are drawn in src/auth/EntryLayout.tsx.
const BELL = [
  [0, 212, 34, 0],
  ...[-1, 1].flatMap((side) => [
    [side * 89, 50, 212, 18],
    [side * 147, 46, 144, 17],
    [side * 180, 40, 34, 12],
  ]),
];
const SAMPLES = 4; // supersampling per axis, for smooth edges

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** Whether a point falls in a rectangle with corners of `radius`, centred on (cx, cy). */
function inRounded(x, y, cx, cy, width, height, radius) {
  const dx = Math.max(Math.abs(x - cx) - (width / 2 - radius), 0);
  const dy = Math.max(Math.abs(y - cy) - (height / 2 - radius), 0);
  return Math.abs(x - cx) <= width / 2 && Math.abs(y - cy) <= height / 2 && Math.hypot(dx, dy) <= radius;
}

/**
 * The app logo. `scale` is the size of the dumbbell (1 = as in the sign-in screen), and
 * `corner` the background radius as a fraction of the icon (0 for full bleed).
 */
function png(size, scale, corner) {
  const center = size / 2;
  // Turns the point 45 degrees instead of the dumbbell, so its parts stay upright.
  const turn = (512 / size / scale) * Math.SQRT1_2;
  const sample = (x, y) => {
    if (!inRounded(x, y, center, center, size, size, size * corner)) return null;
    const u = (x - center - (y - center)) * turn;
    const v = (x - center + (y - center)) * turn;
    return BELL.some(([cx, ...shape]) => inRounded(u, v, cx, 0, ...shape)) ? WHITE : SEAL;
  };

  const stride = 1 + size * 4; // each row starts with a filter byte (0 = none)
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      let inside = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const color = sample(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES);
          if (!color) continue;
          inside++;
          color.forEach((value, c) => (sum[c] += value));
        }
      }
      const at = y * stride + 1 + x * 4;
      sum.forEach((value, c) => (raw[at + c] = inside ? Math.round(value / inside) : 0));
      raw[at + 3] = Math.round((inside / (SAMPLES * SAMPLES)) * 255);
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // truecolour with alpha

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../public/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('icon-192.png', out), png(192, 1, 24 / 92));
writeFileSync(new URL('icon-512.png', out), png(512, 1, 24 / 92));
// Maskable: full bleed, with the dumbbell inside the central safe zone (a circle of radius 0.4).
writeFileSync(new URL('icon-maskable-512.png', out), png(512, 0.9, 0));
// iOS rounds the corners itself.
writeFileSync(new URL('apple-touch-icon.png', out), png(180, 1, 0));
