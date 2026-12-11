import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// ═══ NO PURPLE ═══
//
// The product was white and purple in one theme and black and purple in the other, and the owner
// asked for that to go. The interface is warm neutrals now, and colour belongs to the people and
// agents in a room. This holds the stylesheet and the icon to it: no indigo, violet or purple may
// come back by way of one convenient hex value.

const dir = import.meta.dirname;
const css = readFileSync(resolve(dir, 'globals.css'), 'utf8');
const icon = readFileSync(resolve(dir, 'icon.svg'), 'utf8');

/** Hue in degrees and saturation 0..1 of an sRGB colour. */
function hueAndSaturation(r: number, g: number, b: number): { hue: number; saturation: number } {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const light = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0 };
  const saturation = delta / (1 - Math.abs(2 * light - 1));
  let hue =
    max === rn
      ? ((gn - bn) / delta) % 6
      : max === gn
        ? (bn - rn) / delta + 2
        : (rn - gn) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  return { hue, saturation };
}

/** Every colour written in a file, as [text, r, g, b]. */
function coloursIn(text: string): Array<[string, number, number, number]> {
  const out: Array<[string, number, number, number]> = [];
  for (const m of text.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
    const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    out.push([
      m[0],
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ]);
  }
  for (const m of text.matchAll(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/g)) {
    out.push([m[0], Number(m[1]), Number(m[2]), Number(m[3])]);
  }
  return out;
}

// Between a clear blue (about 220) and a rose (about 330) lies everything a person calls purple.
const isPurple = (r: number, g: number, b: number): boolean => {
  const { hue, saturation } = hueAndSaturation(r, g, b);
  return hue >= 228 && hue <= 322 && saturation > 0.18;
};

describe('the palette', () => {
  it('has no purple, indigo or violet anywhere in the styles or the icon', () => {
    const offenders = [...coloursIn(css), ...coloursIn(icon)]
      .filter(([, r, g, b]) => isPurple(r, g, b))
      .map(([text]) => text);
    expect(offenders, `purple came back: ${[...new Set(offenders)].join(', ')}`).toEqual([]);
  });

  it('draws actions in ink, in both themes', () => {
    expect(css).toMatch(/:root \{[^}]*--indigo: #1c1b19;/s);
    expect(css).toMatch(/html\[data-landing-theme='dark'\] \{[^}]*--indigo: #f2efe9;/s);
  });

  it('gives the mark three members’ colours and no hue of its own', () => {
    for (const n of [1, 2, 3]) {
      expect(css).toMatch(
        new RegExp(
          `\\.app-brand__mark i:nth-child\\(${n}\\) \\{[^}]*background: var\\(--p${n - 1}\\)`,
          's',
        ),
      );
      expect(css).toMatch(
        new RegExp(
          `\\.meet-mark i:nth-child\\(${n}\\) \\{[^}]*background: var\\(--p${n - 1}\\)`,
          's',
        ),
      );
    }
  });

  it('sets the headline’s turning word apart by letterform, not colour', () => {
    const rule = /\.meet-title em \{([^}]*)\}/s.exec(css)?.[1] ?? '';
    expect(rule).toContain('font-style: italic');
    expect(rule).toContain('serif');
    expect(rule).not.toMatch(/color:/);
  });
});
