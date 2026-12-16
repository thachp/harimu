/** #1746: /world reflows at a 260 px layout viewport with no horizontal scroll and nothing clipped (ARC ruling on #1746). CSS/layout only, scoped to
 *  /world, on the existing UI_PACK 86 and GRAY 131 flags. Also folds in QA1's #1755 nits: one #download link in the header, gold nav links, and a
 *  positioned .world-dash so the visually hidden map svg and table stay inside it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

const read = async f => (await readFile(new URL(`../${f}`, import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (css, selector) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(m => m[1].split(',').map(s => s.trim()).includes(selector)).map(m => m[2]).join(';');

test('#1746 CSS: grid and flex children can shrink, long words wrap, and the hidden map table cannot widen the page', async () => {
  const css = await read('app/world/world-dashboard.css');
  const shrink = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(m => /min-width: 0/.test(m[2]) && /max-width: 100%/.test(m[2]));
  assert.ok(shrink, 'a min-width: 0; max-width: 100% rule exists');
  for (const sel of ['.world-dash main > *', '.world-dash-panel', '.world-dash-nations > li', '.world-dash-head > *', '.world-dash-nav']) assert.ok(shrink[1].includes(sel), `${sel} can shrink`);
  assert.match(rule(css, '.world-dash code'), /overflow-wrap: break-word/);
  assert.doesNotMatch(css, /overflow-wrap:\s*anywhere|word-break:\s*break-all/, 'no break-all');
  assert.match(rule(css, '.world-dash-map'), /min-width: 0/);
  const narrow = css.slice(css.indexOf('@media (max-width: 480px)'));
  assert.ok(css.includes('@media (max-width: 480px)'), 'narrow-width rules exist');
  assert.match(rule(narrow, '.world-dash main'), /padding: 12px/);
  assert.match(rule(narrow, '.world-dash-nations'), /grid-template-columns: minmax\(0, 1fr\)/, 'nation cards drop the 220 px minimum');
  assert.match(rule(css, 'table.world-dash-sr'), /display: block/, 'the hidden table is not laid out as a table, which ignores width: 1px');
  assert.match(rule(css, '.world-dash-sr'), /clip-path: inset\(50%\)/);
});

test('#1746 QA1 #1755 nits: one #download link, gold nav links, positioned .world-dash; no flag, pin or / change', async () => {
  const client = await read('app/world/world-dashboard.tsx'), css = await read('app/world/world-dashboard.css');
  assert.equal((client.match(/href="#download"/g) ?? []).length, 0);
  assert.equal([...client.matchAll(/href=\{`#\$\{id\}`\}/g)].length, 1, 'the nav is the only source of section links');
  assert.match(client, /['download', 'Download Harimu']/);
  assert.doesNotMatch(client, /<a href="#download">Download<\/a>/);
  assert.match(client, /<nav aria-label="World sections">/);
  assert.match(rule(css, '.world-dash-nav a'), /color: #f1d58a/);
  assert.match(rule(css, '.world-dash'), /position: relative/);
  assert.doesNotMatch(await read('app/page.tsx'), /world-dash/, '/ is untouched');
  assert.match(await read('app/world/page.tsx'), /if \(!worldDashboardEnabled\(\)\) notFound\(\);/, 'flag-off page still 404s before any read');
});
