import { describe, expect, it } from 'vitest';
import en from '@locales/en.json';
import sq from '@locales/sq.json';
import de from '@locales/de.json';

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else Object.assign(out, flatten(v, key));
  }
  return out;
}

/** ICU arguments: `{name}` or `{name, plural, ...}` – ignores words inside plural branches. */
function icuArgs(message: string): string[] {
  const args = new Set<string>();
  const re = /\{\s*([A-Za-z_][\w]*)\s*(?=[,}])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(message))) args.add(m[1]);
  return [...args].sort();
}

const locales = { en: flatten(en as Tree), sq: flatten(sq as Tree), de: flatten(de as Tree) };

describe('translation completeness', () => {
  it('all three languages have exactly the same keys', () => {
    const enKeys = Object.keys(locales.en).sort();
    expect(Object.keys(locales.sq).sort()).toEqual(enKeys);
    expect(Object.keys(locales.de).sort()).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(900);
  });

  it('no translation is empty or left in English by accident for key UI labels', () => {
    for (const [key, value] of Object.entries(locales.sq)) expect(value.trim().length, key).toBeGreaterThan(0);
    for (const [key, value] of Object.entries(locales.de)) expect(value.trim().length, key).toBeGreaterThan(0);
    // spot checks from the specification's reference table
    expect(locales.sq['nav.tabs.home']).toBe('Kryefaqja');
    expect(locales.de['nav.tabs.home']).toBe('Startseite');
    expect(locales.sq['route.instructions.turnLeft']).toBe('Kthehuni majtas');
    expect(locales.de['route.instructions.turnRight']).toBe('Biegen Sie rechts ab');
    expect(locales.sq['map.panel.accessible']).toBe('Itinerar i aksesueshëm');
    expect(locales.de['map.panel.accessible']).toBe('Barrierefreie Route');
  });

  it('ICU placeholders match across languages', () => {
    for (const key of Object.keys(locales.en)) {
      const ref = icuArgs(locales.en[key]);
      expect(icuArgs(locales.sq[key]), `sq ${key}`).toEqual(ref);
      expect(icuArgs(locales.de[key]), `de ${key}`).toEqual(ref);
    }
  });

  it('keeps the Albanian and German special characters intact (UTF-8)', () => {
    const sqText = JSON.stringify(sq);
    const deText = JSON.stringify(de);
    for (const ch of ['ë', 'ç']) expect(sqText).toContain(ch);
    for (const ch of ['ä', 'ö', 'ü', 'ß']) expect(deText).toContain(ch);
  });
});
