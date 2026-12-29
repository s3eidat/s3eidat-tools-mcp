import { z } from 'zod';
import { defineTool, ToolError } from '../../../registry.js';

// sRGB transfer function: IEC 61966-2-1, as in CSS Color 4 (https://www.w3.org/TR/css-color-4/#color-conversion-code).
// OKLab matrices: Björn Ottosson, https://bottosson.github.io/posts/oklab/, the same ones CSS Color 4 uses.

/** sRGB channels from 0 to 1. Values outside that range mean the colour is not in sRGB. */
export type Srgb = [number, number, number];
/** OKLCH: lightness 0–1, chroma 0 and up, hue in degrees 0–360. */
export type Oklch = [number, number, number];

const NUM = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';
const SEP = '\\s*[,\\s]\\s*';

const toLinear = (c: number) => (Math.abs(c) <= 0.04045 ? c / 12.92 : Math.sign(c) * ((Math.abs(c) + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (Math.abs(c) <= 0.0031308 ? c * 12.92 : Math.sign(c) * (1.055 * Math.abs(c) ** (1 / 2.4) - 0.055));

export function srgbToOklch(rgb: Srgb): Oklch {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const H = C < 1e-7 ? 0 : (Math.atan2(B, A) * 180) / Math.PI;
  return [L, C < 1e-7 ? 0 : C, (H + 360) % 360];
}

export function oklchToSrgb([L, C, H]: Oklch): Srgb {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toGamma) as Srgb;
}

export function hslToSrgb(h: number, s: number, l: number): Srgb {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** Hue in degrees, saturation and lightness from 0 to 1. */
export function srgbToHsl([r, g, b]: Srgb): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

/** Hue with an optional unit (deg, rad, grad, turn), in degrees from 0 to 360. */
function hue(text: string): number {
  const m = new RegExp(`^(${NUM})(deg|rad|grad|turn)?$`).exec(text);
  if (!m) return NaN;
  const v = Number(m[1]);
  const deg = m[2] === 'rad' ? (v * 180) / Math.PI : m[2] === 'grad' ? v * 0.9 : m[2] === 'turn' ? v * 360 : v;
  return ((deg % 360) + 360) % 360;
}

function bad(input: string): never {
  throw new ToolError(
    `"${input}" is not a colour this tool reads. Use #rgb, #rrggbb, rgb(r, g, b) with 0–255, ` +
      'hsl(h, s%, l%) or oklch(L C H) with L as 0–1 or a percentage. Transparency is not supported.',
  );
}

export type ColorFormat = 'hex' | 'rgb' | 'hsl' | 'oklch';

/** Reads one colour. sRGB formats come back as channels 0–1; OKLCH comes back as it was given. */
export function parseAnyColor(input: string): { format: ColorFormat; srgb?: Srgb; oklch?: Oklch } {
  const s = input.trim().toLowerCase();
  let m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (m) {
    const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return { format: 'hex', srgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Srgb };
  }
  m = new RegExp(`^rgb\\(\\s*(${NUM})${SEP}(${NUM})${SEP}(${NUM})\\s*\\)$`).exec(s);
  if (m) {
    const rgb = [m[1], m[2], m[3]].map(Number);
    if (rgb.some((c) => !(c >= 0 && c <= 255))) bad(input);
    return { format: 'rgb', srgb: rgb.map((c) => c / 255) as Srgb };
  }
  m = new RegExp(`^hsl\\(\\s*(${NUM}(?:deg|rad|grad|turn)?)${SEP}(${NUM})%${SEP}(${NUM})%\\s*\\)$`).exec(s);
  if (m) {
    const h = hue(m[1]);
    const sat = Number(m[2]);
    const light = Number(m[3]);
    if (Number.isNaN(h) || !(sat >= 0 && sat <= 100) || !(light >= 0 && light <= 100)) bad(input);
    return { format: 'hsl', srgb: hslToSrgb(h, sat / 100, light / 100) };
  }
  m = new RegExp(`^oklch\\(\\s*(${NUM})(%?)\\s+(${NUM})(%?)\\s+(${NUM}(?:deg|rad|grad|turn)?|none)\\s*\\)$`).exec(s);
  if (m) {
    const L = Number(m[1]) / (m[2] ? 100 : 1);
    const C = Number(m[3]) * (m[4] ? 0.4 / 100 : 1); // CSS: 100% chroma is 0.4
    const H = m[5] === 'none' ? 0 : hue(m[5]);
    if (!(L >= 0 && L <= 1) || !(C >= 0) || Number.isNaN(H)) bad(input);
    return { format: 'oklch', oklch: [L, C, H] };
  }
  bad(input);
}

const round = (v: number, digits: number) => {
  const r = Number(v.toFixed(digits));
  return Object.is(r, -0) ? 0 : r;
};
const to255 = (c: number) => Math.round(Math.min(1, Math.max(0, c)) * 255);

export default defineTool({
  name: 'color_convert',
  title: 'Colour converter (HEX, RGB, HSL, OKLCH)',
  description:
    'Convert a colour given as HEX (#rgb or #rrggbb), rgb(r, g, b) with 0–255, hsl(h, s%, l%) or oklch(L C H) into all ' +
    'four. OKLCH lightness is 0–1 or a percentage, and the hue is in degrees. Some OKLCH colours cannot be shown on an ' +
    'sRGB screen: then inSrgb is false, the HEX, RGB and HSL results are the nearest colour with each channel clipped to ' +
    '0–255, and the note says so. Transparency is not supported.',
  inputSchema: z.object({
    color: z.string().min(1).max(100).describe('A colour, e.g. "#663399", "rgb(102, 51, 153)", "hsl(270, 50%, 40%)" or "oklch(62.8% 0.2577 29.23)".'),
  }),
  outputSchema: z.object({
    input: z.enum(['hex', 'rgb', 'hsl', 'oklch']).describe('The format of the colour that was given.'),
    hex: z.string().describe('#rrggbb.'),
    rgb: z.string().describe('rgb(r, g, b) with 0–255.'),
    hsl: z.string().describe('hsl(h, s%, l%), rounded to 1 decimal.'),
    oklch: z.string().describe('oklch(L% C H): lightness in percent (2 decimals), chroma (4 decimals), hue in degrees (2 decimals).'),
    inSrgb: z.boolean().describe('False when the colour is outside sRGB, so HEX, RGB and HSL are clipped.'),
    note: z.string().optional().describe('Set when the colour is outside sRGB.'),
  }),
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  examples: [
    { input: { color: '#663399' }, output: { input: 'hex', hex: '#663399', rgb: 'rgb(102, 51, 153)', hsl: 'hsl(270, 50%, 40%)' } },
    { input: { color: 'oklch(70% 0.4 150)' }, note: 'Outside sRGB: inSrgb is false and HEX, RGB and HSL are clipped.' },
  ],
  run(input) {
    const parsed = parseAnyColor(input.color);
    const lch = parsed.oklch ?? srgbToOklch(parsed.srgb!);
    const srgb = parsed.srgb ?? oklchToSrgb(lch);
    // Half a step of 8 bits: anything closer to the range than that still rounds to a real colour.
    const inSrgb = srgb.every((c) => c >= -0.5 / 255 && c <= 1 + 0.5 / 255);
    const rgb = srgb.map(to255) as [number, number, number];
    const [h, sat, light] = srgbToHsl(rgb.map((c) => c / 255) as Srgb);
    const [L, C, H] = lch;
    return {
      input: parsed.format,
      hex: '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join(''),
      rgb: `rgb(${rgb.join(', ')})`,
      hsl: `hsl(${round(h, 1)}, ${round(sat * 100, 1)}%, ${round(light * 100, 1)}%)`,
      oklch: `oklch(${round(L * 100, 2)}% ${round(C, 4)} ${round(H, 2)})`,
      inSrgb,
      ...(inSrgb ? {} : { note: 'This colour is outside sRGB, so a screen cannot show it exactly. HEX, RGB and HSL are the nearest sRGB colour with each channel clipped.' }),
    };
  },
});
