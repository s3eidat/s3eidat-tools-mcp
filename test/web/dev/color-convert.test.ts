import { describe, expect, it } from 'vitest';
import tool, { oklchToSrgb, parseAnyColor, srgbToOklch } from '../../../src/tools/web/dev/color-convert.js';
import { call } from '../../helpers.js';

interface Result {
  input: string;
  hex: string;
  rgb: string;
  hsl: string;
  oklch: string;
  inSrgb: boolean;
  note?: string;
}

describe('color_convert', () => {
  // Known answers from the issue: #663399 is rebeccapurple, rgb(102, 51, 153) and hsl(270, 50%, 40%) in CSS Color 4.
  it('converts #663399 to RGB and HSL', async () => {
    const r = await call<Result>(tool, { color: '#663399' });
    expect(r).toMatchObject({ input: 'hex', hex: '#663399', rgb: 'rgb(102, 51, 153)', hsl: 'hsl(270, 50%, 40%)', inSrgb: true });
    expect(r.note).toBeUndefined();
  });

  it('gives the same colour from RGB, HSL and short hex', async () => {
    for (const color of ['rgb(102, 51, 153)', 'RGB(102 51 153)', 'hsl(270, 50%, 40%)', 'hsl(270deg 50% 40%)', '663399']) {
      const r = await call<Result>(tool, { color });
      expect([r.hex, r.rgb, r.hsl], color).toEqual(['#663399', 'rgb(102, 51, 153)', 'hsl(270, 50%, 40%)']);
    }
    expect((await call<Result>(tool, { color: '#fff' })).hex).toBe('#ffffff');
  });

  it('gives white an OKLCH lightness of 100% and black 0%, both with no chroma', async () => {
    expect((await call<Result>(tool, { color: '#ffffff' })).oklch).toBe('oklch(100% 0 0)');
    expect((await call<Result>(tool, { color: '#000000' })).oklch).toBe('oklch(0% 0 0)');
    expect(srgbToOklch([1, 1, 1])[0]).toBeCloseTo(1, 6);
    expect(srgbToOklch([0, 0, 0])[0]).toBe(0);
  });

  it('matches the OKLCH of sRGB red in CSS Color 4, oklch(62.8% 0.2577 29.23)', async () => {
    const r = await call<Result>(tool, { color: '#ff0000' });
    const [L, C, H] = r.oklch.match(/[\d.]+/g)!.map(Number);
    expect(L).toBeCloseTo(62.8, 1);
    expect(C).toBeCloseTo(0.2577, 3);
    expect(H).toBeCloseTo(29.23, 1);
    const back = await call<Result>(tool, { color: 'oklch(62.8% 0.2577 29.23)' });
    expect([back.input, back.hex, back.inSrgb]).toEqual(['oklch', '#ff0000', true]);
  });

  it('reads OKLCH lightness as 0–1 or a percentage, and hue units', async () => {
    const a = await call<Result>(tool, { color: 'oklch(0.628 0.2577 29.23)' });
    const b = await call<Result>(tool, { color: 'oklch(62.8% 0.2577 0.08119turn)' });
    expect(a.hex).toBe('#ff0000');
    expect(b.hex).toBe('#ff0000');
  });

  it('round-trips sRGB colours through OKLCH', () => {
    for (const rgb of [[0.4, 0.2, 0.6], [0, 0.5, 1], [0.93, 0.87, 0.1], [0.2, 0.2, 0.2]] as const) {
      const back = oklchToSrgb(srgbToOklch([...rgb]));
      back.forEach((c, i) => expect(c).toBeCloseTo(rgb[i], 5));
    }
  });

  it('says clearly when an OKLCH colour is outside sRGB', async () => {
    const r = await call<Result>(tool, { color: 'oklch(70% 0.4 150)' });
    expect(r.inSrgb).toBe(false);
    expect(r.note).toMatch(/outside sRGB/);
    expect(r.hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(r.oklch).toBe('oklch(70% 0.4 150)');
  });

  it('rejects colours it cannot read', () => {
    for (const color of ['red', '#12345', 'rgb(256, 0, 0)', 'rgb(1, 2)', 'hsl(10, 120%, 50%)', 'oklch(1.5 0.1 20)', 'rgb(0 0 0 / 50%)', 'oklch(50% -0.1 20)']) {
      expect(() => parseAnyColor(color), color).toThrow(/not a colour this tool reads/);
    }
  });
});
