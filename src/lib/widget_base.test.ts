/**
 * Tests for the base sheet, the stylesheet webpack gives every widget that does not
 * import style.css (src/widget_base.css explains). Run with `npm test`.
 *
 * What they guard is a fault nobody sees on a computer: a class or a colour that
 * RemNote's stylesheet supplies on desktop and that the widget does not carry, so it
 * is missing on iOS only.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..', '..');
const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8');

describe('widget base sheet', () => {
  it('has RemNote\'s rules for every RemNote class the source uses', () => {
    // Compares with the RemNote installed on this machine; passes where there is none.
    const run = spawnSync(
      process.execPath,
      [resolve(ROOT, 'scripts/widget_base/extract_remnote_utilities.js'), '--check'],
      { encoding: 'utf8' }
    );
    assert.equal(run.status, 0, run.stderr || run.stdout);
  });

  it('has a fallback for every RemNote colour variable it uses', () => {
    const sheets = read('src/widget_base.css') + read('src/widget_base_utilities.css');
    const fallback = read('src/rn_remnote_vars.css');
    const used = new Set(Array.from(sheets.matchAll(/var\((--rn-[A-Za-z0-9_-]+)/g), (m) => m[1]));
    const missing = [...used].filter((name) => !new RegExp(`${name}\\s*:`).test(fallback)).sort();
    assert.deepEqual(missing, [], `add to src/rn_remnote_vars.css: ${missing.join(' ')}`);
  });

  it('gives these widgets no variable RemNote does not define', () => {
    // --rn-clr-border-primary and --rn-clr-blue are the plugin's own (rn_theme_vars.css).
    // Defined in the base, they would draw borders that desktop has never shown.
    const names = Array.from(read('src/rn_remnote_vars.css').matchAll(/(--rn-[A-Za-z0-9_-]+)\s*:/g), (m) => m[1]);
    assert.deepEqual(names.filter((name) => /^--rn-clr-(border-primary|blue)$/.test(name)), []);
  });

  it('leaves Tailwind\'s reset out', () => {
    // These widgets were adjusted by eye without it; style.css is where it lives.
    assert.doesNotMatch(read('src/widget_base.css'), /@tailwind\s+base/);
  });
});
