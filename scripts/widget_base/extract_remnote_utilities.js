#!/usr/bin/env node
// scripts/widget_base/extract_remnote_utilities.js
//
// Writes src/widget_base_utilities.css: RemNote's own definitions of the CSS classes
// this plugin uses, taken from the stylesheets of an installed RemNote.
//
// Why a copy and not our own Tailwind build: a widget that imports no stylesheet is
// laid out, on desktop, by RemNote's classes, and those are not Tailwind's defaults
// (`.text-sm` has no line-height, shadows and transforms are written differently).
// On iOS RemNote's stylesheet does not reach the frame. To look the same there, the
// widget has to carry the same rules (src/widget_base.css says the rest).
//
// Run it again when such a widget starts using a class the file does not have
// (src/widget_base.test.ts tells), or after a RemNote release changed its classes:
//
//   node scripts/widget_base/extract_remnote_utilities.js [RemNote build folder]
//   node scripts/widget_base/extract_remnote_utilities.js --check
//
// The folder is the one holding static/css and offline_assets; by default the newest
// under ~/Library/Application Support/RemNote/build_overrides.
//
// --check writes nothing. It exits 1 when the source uses a RemNote class the file
// does not have, and 0 otherwise: also where no RemNote is installed (nothing to
// compare with), and when only RemNote's wording of a rule changed (it says so).

const fs = require('fs');
const os = require('os');
const path = require('path');
const postcss = require('postcss');
const selectorParser = require('postcss-selector-parser');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'src', 'widget_base_utilities.css');

function newestBuild() {
  const base = path.join(os.homedir(), 'Library', 'Application Support', 'RemNote', 'build_overrides');
  const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  const versions = fs
    .readdirSync(base)
    .filter((v) => fs.existsSync(path.join(base, v, 'static', 'css')))
    .sort(cmp);
  if (!versions.length) throw new Error(`no RemNote build under ${base}`);
  return path.join(base, versions[versions.length - 1]);
}

function walk(dir, test, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, test, out);
    else if (test(p)) out.push(p);
  }
  return out;
}

/** Every whitespace- or quote-delimited token of the plugin's source. */
function sourceTokens() {
  const tokens = new Set();
  const files = walk(path.join(ROOT, 'src'), (p) => /\.(tsx?|jsx?)$/.test(p) && !/\.test\.ts$/.test(p));
  for (const file of files) {
    for (const token of fs.readFileSync(file, 'utf8').split(/[\s"'`]+/)) {
      if (token) tokens.add(token);
    }
  }
  // A theme name is no class of ours: counted, it would pull in RemNote's whole palette.
  FRAME_CLASSES.forEach((name) => tokens.delete(name));
  return tokens;
}

/** The frame's link order: the two main sheets, then the chunks. */
function hostStylesheets(build) {
  const dist = path.join(build, 'offline_assets', 'dist');
  const css = path.join(build, 'static', 'css');
  const names = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.css')).sort() : []);
  const staticNames = names(css);
  return [
    ...names(dist).map((f) => path.join(dist, f)),
    ...staticNames.filter((f) => f.startsWith('main.')).map((f) => path.join(css, f)),
    ...staticNames.filter((f) => !f.startsWith('main.')).map((f) => path.join(css, f)),
  ];
}

/** The body carries one of these in a plugin frame too. */
const FRAME_CLASSES = new Set(['dark', 'light']);

function generate(build) {
  const tokens = sourceTokens();
  const kept = [];
  const seen = new Set();
  const classes = new Set();
  const keyframes = new Map();
  const animationNames = new Set();

  for (const file of hostStylesheets(build)) {
    const root = postcss.parse(fs.readFileSync(file, 'utf8'), { from: file });
    root.walkAtRules(/keyframes$/, (at) => {
      if (!keyframes.has(at.params)) keyframes.set(at.params, at.toString());
    });
    root.walkRules((rule) => {
      const wrappers = [];
      for (let n = rule.parent; n && n.type !== 'root'; n = n.parent) {
        if (/keyframes$/.test(n.name) || n.name === 'font-face') return;
        wrappers.unshift(`@${n.name} ${n.params}`);
      }
      const selectors = [];
      const used = [];
      try {
        selectorParser((list) => {
          list.each((selector) => {
            let ours = 0;
            let ok = true;
            const names = [];
            selector.walk((node) => {
              if (node.type === 'id') ok = false;
              if (node.type !== 'class') return;
              if (tokens.has(node.value)) {
                ours += 1;
                names.push(node.value);
              } else if (!FRAME_CLASSES.has(node.value)) {
                ok = false;
              }
            });
            if (ok && ours > 0) {
              selectors.push(String(selector).trim());
              used.push(...names);
            }
          });
        }).processSync(rule.selector);
      } catch {
        return;
      }
      if (!selectors.length) return;
      const body = rule.nodes
        .filter((n) => n.type === 'decl')
        .map((d) => `${d.prop}:${d.value}${d.important ? '!important' : ''}`)
        .join(';');
      if (!body) return;
      const text = `${selectors.join(',')}{${body}}`;
      const key = wrappers.join('|') + text;
      if (seen.has(key)) return;
      seen.add(key);
      used.forEach((c) => classes.add(c));
      for (const d of rule.nodes) {
        if (d.type === 'decl' && /^animation(-name)?$/.test(d.prop)) {
          for (const word of d.value.split(/[\s,]+/)) animationNames.add(word);
        }
      }
      kept.push(wrappers.reduceRight((inner, w) => `${w}{${inner}}`, text));
    });
  }

  const frames = [...keyframes].filter(([name]) => animationNames.has(name)).map(([, text]) => text.replace(/\s+/g, ' '));
  const version = path.basename(build);
  const header =
    `/*\n * GENERATED by scripts/widget_base/extract_remnote_utilities.js. Do not edit.\n *\n` +
    ` * RemNote ${version}'s own rules for the classes this plugin uses (${classes.size} classes,\n` +
    ` * ${kept.length} rules), in RemNote's order. Part of the base sheet: see src/widget_base.css.\n */\n`;
  const css = `${header}${frames.join('\n')}${frames.length ? '\n' : ''}${kept.join('\n')}\n`;
  return { css, classes, rules: kept.length, version };
}

/** The class names a stylesheet text has rules for. */
function classesOf(css) {
  const names = new Set();
  postcss.parse(css).walkRules((rule) => {
    try {
      selectorParser((list) => list.walkClasses((node) => names.add(node.value))).processSync(rule.selector);
    } catch {
      /* not a selector we wrote */
    }
  });
  return names;
}

function check() {
  let build;
  try {
    build = newestBuild();
  } catch {
    console.log('widget base: no RemNote installed here, nothing to compare with');
    return 0;
  }
  const fresh = generate(build);
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  const have = classesOf(current);
  const missing = [...fresh.classes].filter((name) => !have.has(name) && !FRAME_CLASSES.has(name)).sort();
  if (missing.length) {
    console.error(
      `widget base: ${path.relative(ROOT, OUT)} lacks RemNote's rules for: ${missing.join(' ')}\n` +
        `A widget without style.css would show them on desktop and not on iOS. Run:\n` +
        `  node scripts/widget_base/extract_remnote_utilities.js`
    );
    return 1;
  }
  if (fresh.css !== current) {
    console.log(
      `widget base: RemNote ${fresh.version} words some rules differently than the committed file; ` +
        `run the script when convenient`
    );
  }
  return 0;
}

function main() {
  if (process.argv[2] === '--check') process.exit(check());
  const build = process.argv[2] ? path.resolve(process.argv[2]) : newestBuild();
  const result = generate(build);
  fs.writeFileSync(OUT, result.css);
  console.log(
    `${path.relative(ROOT, OUT)}: ${result.classes.size} classes, ${result.rules} rules, from RemNote ${result.version}`
  );
}

main();
