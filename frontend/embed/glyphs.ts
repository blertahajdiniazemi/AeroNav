/**
 * Glyph ranges bundled into the standalone preview so that no `.pbf` files have to be hosted.
 * Albanian, English and German labels only need Basic Latin + Latin-1 (0–255); General Punctuation
 * (8192–8447: en dash, ›) and Letterlike Symbols / Arrows (8448–8703) cover the symbols used in
 * names and route markers. Other ranges resolve to an empty glyph set.
 */
import regular0 from '../assets/glyphs/Inter-Regular/0-255.pbf?inline';
import regular8192 from '../assets/glyphs/Inter-Regular/8192-8447.pbf?inline';
import regular8448 from '../assets/glyphs/Inter-Regular/8448-8703.pbf?inline';
import semibold0 from '../assets/glyphs/Inter-SemiBold/0-255.pbf?inline';
import semibold8192 from '../assets/glyphs/Inter-SemiBold/8192-8447.pbf?inline';
import semibold8448 from '../assets/glyphs/Inter-SemiBold/8448-8703.pbf?inline';

export const EMBED_GLYPHS: Record<string, string> = {
  'Inter-Regular/0-255': regular0,
  'Inter-Regular/8192-8447': regular8192,
  'Inter-Regular/8448-8703': regular8448,
  'Inter-SemiBold/0-255': semibold0,
  'Inter-SemiBold/8192-8447': semibold8192,
  'Inter-SemiBold/8448-8703': semibold8448,
};
