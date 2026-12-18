// Regenerate: npx -p sharp node variants/sf2e/tools/navy-texture.mjs variants/sf2e/skins/starfinder/frames/navy.png
import sharp from "sharp";
// A tileable, cloudy navy texture in the style of a watercolor-washed sidebar:
// low-frequency mottling plus fine grain. Procedural, so it's our own art.
const [out] = process.argv.slice(2);
const N = 512;
const base = [18, 45, 69]; // average navy
let seed = 20261218;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
// Periodic value noise: a lattice of `cells` that wraps, smoothstep-interpolated.
function layer(cells, cellsY = cells) {
  const g = Array.from({ length: cells * cellsY }, rand);
  const at = (x, y) => g[((y % cellsY + cellsY) % cellsY) * cells + ((x % cells + cells) % cells)];
  const s = (t) => t * t * (3 - 2 * t);
  return (px, py) => {
    const fx = (px / N) * cells, fy = (py / N) * cellsY;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = s(fx - x0), ty = s(fy - y0);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
}
// Mid-size mottling, then fine grain, then long thin fibers both ways.
const octaves = [
  [layer(3), 0.3], [layer(6), 0.25], [layer(12), 0.15], [layer(32), 0.08], [layer(128), 0.04],
  [layer(256, 12), 0.05], [layer(12, 256), 0.05],
];
const buf = Buffer.alloc(N * N * 3);
const vals = new Float32Array(N * N);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  let v = 0; for (const [f, w] of octaves) v += f(x, y) * w;
  vals[y * N + x] = v;
}
let mean = 0; for (const v of vals) mean += v; mean /= vals.length;
let varr = 0; for (const v of vals) varr += (v - mean) ** 2; const sd = Math.sqrt(varr / vals.length);
for (let i = 0; i < vals.length; i++) {
  const z = (vals[i] - mean) / sd;           // standardized cloud value
  const grain = (rand() - 0.5) * 0.04;       // fine paper grain
  const k = 1 + z * 0.12 + grain;            // ~13% swing, like the reference
  for (let c = 0; c < 3; c++) buf[i * 3 + c] = Math.max(0, Math.min(255, Math.round(base[c] * k)));
}
await sharp(buf, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile(out);
const st = await sharp(out).stats();
console.log(st.channels.slice(0, 3).map((c) => ({ mean: Math.round(c.mean), std: +c.stdev.toFixed(1) })));
