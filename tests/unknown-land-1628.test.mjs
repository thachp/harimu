/** #1628 (docs §22.7, §11.5): a fogged squares body pins revealed squares to x,y and fills the rest with non-interactive Unknown land.
 *  Reuses HARIMU_KORUND_MAP_FOG_ENABLED. No new flag, no UI_PACK, no migration. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import * as labels from '../lib/map-zone-labels.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_KORUND_MAP_FOG_ENABLED';
const require = createRequire(import.meta.url);
const read = file => readFileSync(file, 'utf8');
const js = ts.transpileModule(read('app/world-zones.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', js)(mod.exports, name => {
  if (name === '@/lib/land-copy') return { zoneTooltips: {} };
  if (name === '@/lib/map-zone-labels') return labels;
  if (name === '@/lib/map-ownership') return require('../lib/map-ownership.ts');
  if (name === './world-zones.module.css') return { __esModule: true, default: new Proxy({}, { get: (_, k) => String(k) }) };
  if (name === '@/lib/map-zones') return {};
  if (name === './report-button') return { ReportButton: () => null };
  if (name === '@clerk/nextjs') return { useAuth: () => ({ isSignedIn: false }) };
  return require(name);
}, mod);
const { WorldZones, zoneGridCells, UNKNOWN_LAND, unknownLandFill, zoneColors } = mod.exports;

const square = (x, y, extra = {}) => ({ x, y, zone: 'wildlands', owner: null, terrain: 'plains', resource: null, feature: null, ...extra });
const placed = style => [style.gridColumn, style.gridRow].map(value => String(value ?? '').split(' ')[0]);

const w = new Window({ url: 'http://localhost/' });
globalThis.window = w; globalThis.document = w.document; globalThis.sessionStorage = w.sessionStorage; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react'); const { createRoot } = require('react-dom/client'); const { act } = React;
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
// A click that selects a square opens the inspector, and assert.equal on that node never returns
// (happy-dom walks a circular tree). Compare scalars, and bound the click so a miss fails.
const within = async (ms, run) => {
  let timer;
  try {
    return await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms); })]);
  } finally { clearTimeout(timer); }
};
const reactProps = node => {
  const key = Object.getOwnPropertyNames(node).find(name => name.startsWith('__reactProps$'));
  assert.equal(typeof key, 'string', 'rendered cell is missing React props');
  return node[key];
};
const assertHoleIsInert = hole => {
  const props = reactProps(hole);
  assert.equal(typeof props.onClick, 'undefined', 'Unknown land has a click handler');
  assert.equal(hole.onclick, null);
  assert.equal(props.role ?? null, null);
  assert.equal(hole.getAttribute('role'), null);
  assert.equal(props.tabIndex ?? null, null);
  assert.equal(hole.getAttribute('tabindex'), null);
  assert.equal(hole.tabIndex, -1);
};

async function mount(body) {
  sessionStorage.clear();
  const calls = [];
  globalThis.fetch = async url => {
    const href = String(url);
    calls.push(href);
    if (href.includes('/ownership')) return new Response(JSON.stringify({ contested: [], occupied: [] }), { status: 200 });
    if (href.includes('/registry')) return new Response('null', { status: 200 });
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
  await act(async () => root.render(React.createElement(WorldZones)));
  await flush();
  const box = el.querySelector('input[type="checkbox"]');
  if (!box.checked) { await act(async () => box.click()); await flush(); }
  return { el, calls, grid: el.querySelector('[role="group"]'), close: () => act(async () => root.unmount()) };
}

describe('#1628 unknown land', { concurrency: false }, () => {
test('fogged cells pin to x,y; an unfogged body keeps array order and adds no grid placement', () => {
  const revealed = square(2, 1, { zone: 'frontier', owner: 'korund', terrain: 'mountains', feature: 'capital' });
  const body = { width: 3, height: 2, fogged: true, squares: [revealed] };
  const cells = zoneGridCells(body);
  assert.equal(cells.length, 6);
  assert.equal(cells.filter(cell => cell.kind === 'unknown').length, 5);
  assert.deepEqual(cells.map(cell => cell.kind === 'square' ? [cell.square.x, cell.square.y, cell.column, cell.row] : ['hole', cell.column, cell.row]), [
    ['hole', 1, 1], ['hole', 2, 1], ['hole', 3, 1],
    ['hole', 1, 2], ['hole', 2, 2], [2, 1, 3, 2],
  ]);
  const scrambled = { width: 3, height: 1, squares: [square(2, 0), square(0, 0)] };
  assert.deepEqual(zoneGridCells(scrambled).map(cell => cell.square.x), [2, 0]);
  assert.ok(zoneGridCells(scrambled).every(cell => cell.column === undefined && cell.row === undefined));
  assert.deepEqual(zoneGridCells({ ...scrambled, fogged: false }).map(cell => cell.square.x), [2, 0]);
});

test('Unknown land is not a control, and an unfogged grid does not place or fill', async () => {
  const revealed = square(2, 1, { zone: 'frontier', owner: 'korund', terrain: 'mountains', feature: 'capital' });
  const on = await mount({ width: 3, height: 2, fogged: true, squares: [revealed] });
  const children = [...on.grid.children];
  assert.equal(children.length, 6);
  const holes = children.filter(node => node.textContent === UNKNOWN_LAND);
  assert.equal(holes.length, 5);
  assert.equal(on.grid.querySelectorAll('button').length, 1, 'holes are not buttons');
  const button = on.grid.querySelector('button');
  assert.equal(button.getAttribute('aria-label'), 'Square 2, 1: Frontier, capital');
  assert.deepEqual(placed(button.style), ['3', '2'], 'placement follows x,y, not array index 0');
  assert.equal(children[0].tagName, 'SPAN');
  assert.equal(children[0].textContent, UNKNOWN_LAND);
  for (const hole of holes) {
    assert.equal(hole.tagName, 'SPAN');
    assertHoleIsInert(hole);
    assert.equal(hole.style.pointerEvents, 'none');
    assert.equal(hole.style.backgroundColor, unknownLandFill);
    assert.equal(Object.values(zoneColors).includes(unknownLandFill), false);
    await within(1000, () => act(async () => { hole.click(); }));
  }
  assert.equal(on.el.querySelector('[aria-label="Square inspector"]') === null, true, 'clicking Unknown land opened the square inspector');
  assert.equal(on.calls.some(url => url.includes('/registry') || url.includes('/ownership')), false);
  await on.close();

  const off = await mount({ width: 3, height: 1, squares: [square(2, 0, { zone: 'heartland', feature: 'capital' }), square(0, 0)] });
  const buttons = [...off.grid.querySelectorAll('button')];
  assert.deepEqual(buttons.map(node => node.getAttribute('aria-label')), ['Square 2, 0: Heartland, capital', 'Square 0, 0: Wildlands']);
  assert.equal(off.grid.textContent.includes(UNKNOWN_LAND), false);
  assert.ok(buttons.every(node => placed(node.style).every(value => value === '')));
  assert.equal(off.grid.innerHTML.includes('grid-column'), false);
  await off.close();
});

const withheld = (full, fog) => {
  const seen = new Set(fog.squares.flatMap(s => [s.owner, s.terrain, s.resource, s.feature].filter(value => typeof value === 'string')));
  const hidden = full.squares.filter(s => !fog.squares.some(v => v.x === s.x && v.y === s.y));
  const values = [...new Set(hidden.flatMap(s => [s.owner, s.terrain, s.resource, s.feature].filter(value => typeof value === 'string' && value.length > 3 && !seen.has(value))))];
  return { hidden, values };
};
const mentions = (hay, value) => new RegExp(`(?<![A-Za-z0-9])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`).test(hay);

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: fogged body sets fogged and the zone grid never receives withheld attributes`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    const before = await r.call('world/squares', 'alice');
    r.setFixtureEnv(FLAG, 'false');
    const off = await r.call('world/squares', 'alice');
    assert.equal(JSON.stringify(off.data), JSON.stringify(before.data), 'flag off stays byte-identical');
    assert.equal(Object.hasOwn(off.data, 'fogged'), false);
    r.setFixtureEnv(FLAG, 'true');
    const full = await r.call('world/squares', 'bob');
    const anon = await r.call('world/squares');
    const fog = await r.call('world/squares', 'alice');
    assert.equal(Object.hasOwn(full.data, 'fogged'), false);
    assert.equal(Object.hasOwn(anon.data, 'fogged'), false);
    assert.equal(fog.data.fogged, true);
    assert.equal(fog.cache, 'private, no-store');
    const leak = withheld(full.data, fog.data);
    assert.ok(leak.hidden.length > 0 && leak.values.length > 0, 'the mask withholds at least one attribute value');
    const hiddenAt = new Set(leak.hidden.map(s => `${s.x},${s.y}`));
    assert.equal(fog.data.squares.some(s => hiddenAt.has(`${s.x},${s.y}`)), false);
    const body = JSON.stringify(fog.data);
    for (const value of leak.values) assert.equal(mentions(body, value), false, value);

    const view = await mount(fog.data);
    const html = view.grid.innerHTML;
    assert.equal(view.grid.querySelectorAll('button').length, fog.data.squares.length);
    assert.equal([...view.grid.children].filter(node => node.textContent === UNKNOWN_LAND).length, fog.data.width * fog.data.height - fog.data.squares.length);
    const capital = fog.data.squares.find(s => s.feature === 'capital');
    const capitalButton = [...view.grid.querySelectorAll('button')].find(node => node.getAttribute('aria-label')?.startsWith(`Square ${capital.x}, ${capital.y}`));
    assert.deepEqual(placed(capitalButton.style), [String(capital.x + 1), String(capital.y + 1)]);
    for (const value of leak.values) assert.equal(mentions(html, value), false, `DOM leaked ${value}`);
    for (const s of leak.hidden) {
      assert.equal(html.includes(`Square ${s.x}, ${s.y}:`), false, `DOM named hidden square ${s.x},${s.y}`);
      const hole = view.grid.children[s.y * fog.data.width + s.x];
      assert.equal(hole.textContent, UNKNOWN_LAND);
      assert.equal(hole.tagName, 'SPAN');
      assertHoleIsInert(hole);
      assert.equal(hole.querySelector('*') === null, true);
    }
    const sample = view.grid.querySelector('span');
    assertHoleIsInert(sample);
    assert.equal(sample.style.pointerEvents, 'none');
    await within(1000, () => act(async () => { sample.click(); }));
    assert.equal(view.el.querySelector('[aria-label="Square inspector"]') === null, true, 'clicking Unknown land opened the square inspector');
    await view.close();
  });
}

test('the Fog control stays disabled', () => {
  assert.match(read('lib/map-overlays.ts'), /\{ id: 'fog', label: 'Fog', reason: 'Not available yet\. Fog of war is not built\.' \}/);
  assert.doesNotMatch(read('app/world-zones.tsx'), /foggedSquares|map-overlays/);
});
});
