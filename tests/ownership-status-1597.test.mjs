/** #1597: contested and occupied status on the Ownership overlay and the square inspector.
 *  Same gates as the arrays (HARIMU_MAP_OVERLAYS_ENABLED and HARIMU_WAR_ENABLED). No new flag. The squares route stays unchanged. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import * as labels from '../lib/map-zone-labels.ts';
import { CONTESTED_LABEL, CONTESTED_MARK, OCCUPIED_LABEL, OCCUPIED_MARK, ownershipStatusLabel, ownershipStatusLegend, ownershipStatusMarks, squareListed } from '../lib/map-ownership.ts';

const require = createRequire(import.meta.url);
const read = file => readFileSync(file, 'utf8');

test('glyphs are text presentation, and each state pairs its glyph with a word', () => {
  assert.deepEqual([...CONTESTED_MARK].map(c => c.codePointAt(0)), [0x2694, 0xFE0E]);
  assert.deepEqual([...OCCUPIED_MARK].map(c => c.codePointAt(0)), [0x2691, 0xFE0E]);
  assert.equal(CONTESTED_LABEL, 'Contested');
  assert.equal(OCCUPIED_LABEL, 'Occupied');
  assert.equal(ownershipStatusLabel(false, false), null);
  assert.equal(ownershipStatusLabel(true, false), `${CONTESTED_MARK} Contested`);
  assert.equal(ownershipStatusLabel(false, true), `${OCCUPIED_MARK} Occupied`);
  assert.equal(ownershipStatusLabel(true, true), `${CONTESTED_MARK} Contested, ${OCCUPIED_MARK} occupied`);
});

test('marks follow the API lists: a square in both is once, contested first, and an unowned square is kept', () => {
  assert.deepEqual(ownershipStatusMarks(undefined, undefined), []);
  assert.deepEqual(ownershipStatusMarks([], []), []);
  const marks = ownershipStatusMarks([[3, 2], [3, 2], [9, 9]], [[8, 8], [3, 2]]);
  assert.deepEqual(marks.map(m => [m.x, m.y, m.status, m.text]), [
    [3, 2, 'contested occupied', ownershipStatusLabel(true, true)],
    [9, 9, 'contested', ownershipStatusLabel(true, false)],
    [8, 8, 'occupied', ownershipStatusLabel(false, true)],
  ]);
  assert.equal(squareListed([[9, 9]], 9, 9), true);
  assert.equal(squareListed([[9, 9]], 1, 1), false);
  assert.equal(squareListed(undefined, 9, 9), false);
});

test('legend keys appear only for a non-empty array, contested first', () => {
  assert.deepEqual(ownershipStatusLegend(undefined, undefined), []);
  assert.deepEqual(ownershipStatusLegend([], []), []);
  assert.deepEqual(ownershipStatusLegend([[1, 1]], []), [{ status: 'contested', mark: CONTESTED_MARK, label: 'Contested' }]);
  assert.deepEqual(ownershipStatusLegend([], [[2, 2]]), [{ status: 'occupied', mark: OCCUPIED_MARK, label: 'Occupied' }]);
  assert.deepEqual(ownershipStatusLegend([[1, 1]], [[2, 2]]).map(k => k.label), ['Contested', 'Occupied']);
});

test('the squares route stays free of war status, and the UI adds no flag, fog pass, or treaty state', () => {
  assert.doesNotMatch(read('app/api/world/squares/route.ts'), /contested|occupied/);
  const ui = `${read('app/map-overlays.tsx')}\n${read('app/world-zones.tsx')}\n${read('lib/map-ownership.ts')}`;
  assert.match(read('app/world-zones.tsx'), /fetch\('\/api\/world\/ownership'\)/);
  assert.doesNotMatch(ui, /HARIMU_[A-Z0-9_]*STATUS|foggedSquares|demilitar/);
});

const w = new Window({ url: 'http://localhost/' });
globalThis.window = w; globalThis.document = w.document; globalThis.sessionStorage = w.sessionStorage; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react'); const { createRoot } = require('react-dom/client'); const { act } = React;
const overlayJs = ts.transpileModule(read('app/map-overlays.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const overlayMod = { exports: {} };
new Function('exports', 'require', 'module', overlayJs)(overlayMod.exports, n => n.startsWith('../lib/') ? require(`${n}.ts`) : require(n), overlayMod);
const { MapOverlaysControl } = overlayMod.exports;
const zoneJs = ts.transpileModule(read('app/world-zones.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const zoneMod = { exports: {} };
new Function('exports', 'require', 'module', zoneJs)(zoneMod.exports, name => {
  if (name === '@/lib/land-copy') return { zoneTooltips: {} };
  if (name === '@/lib/map-zone-labels') return labels;
  if (name === '@/lib/map-ownership') return require('../lib/map-ownership.ts');
  if (name === './world-zones.module.css') return { __esModule: true, default: new Proxy({}, { get: (_, k) => String(k) }) };
  if (name === '@/lib/map-zones') return {};
  if (name === './report-button') return { ReportButton: () => null };
  if (name === '@clerk/nextjs') return { useAuth: () => ({ isSignedIn: false }) };
  return require(name);
}, zoneMod);
const { WorldZones, squareInspection } = zoneMod.exports;

const owners = { width: 24, height: 18, cells: [[3, 2, 'kindle'], [8, 8, 'aurelle']], totals: [{ nationId: 'kindle', squares: 1 }, { nationId: 'aurelle', squares: 1 }] };
const atWar = { ...owners, contested: [[3, 2], [9, 9]], occupied: [[3, 2], [8, 8]] };
async function mountOverlay(enabled, body, props = {}) {
  const calls = [];
  globalThis.fetch = async url => { calls.push(String(url)); return new Response(JSON.stringify(body), { status: 200 }); };
  const el = document.createElement('div'); el.className = 'game-viewport'; document.body.appendChild(el); const root = createRoot(el);
  window.sessionStorage.setItem('harimu.mapOverlays', JSON.stringify(['ownership']));
  await act(async () => root.render(React.createElement(MapOverlaysControl, { enabled, ...props })));
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  return { el, calls, close: () => act(async () => root.unmount()) };
}
const rowsOf = root => [...root.querySelectorAll('.inspector dt')].map((dt, i) => [dt.textContent, root.querySelectorAll('.inspector dd')[i].textContent]);

test('Ownership overlay: war status is a glyph plus its word, with no extra tint, and only for a non-empty array', async () => {
  const off = await mountOverlay(false, atWar);
  assert.deepEqual(off.calls, []); assert.equal(off.el.querySelector('.map-ownership'), null);
  await off.close();
  const peace = await mountOverlay(true, { ...owners, contested: [], occupied: [] });
  assert.deepEqual(peace.calls, ['/api/world/ownership']);
  assert.equal(peace.el.querySelector('[data-status]'), null);
  assert.deepEqual([...peace.el.querySelectorAll('.map-ownership-key li')].map(li => li.textContent), ['▣ Kindle Republic: 1 square', '◇ Aurelle: 1 square']);
  await peace.close();
  const on = await mountOverlay(true, atWar);
  const layer = on.el.querySelector('.map-ownership');
  const nations = [...layer.querySelectorAll('span[data-nation]')];
  assert.deepEqual(nations.map(c => [c.dataset.nation, c.textContent]), [['kindle', '▣'], ['aurelle', '◇']]);
  assert.ok(nations.every(c => c.style.backgroundColor));
  const marks = [...layer.querySelectorAll('span[data-status]')];
  assert.deepEqual(marks.map(c => [c.dataset.status, c.dataset.x, c.dataset.y, c.textContent, c.style.backgroundColor]), [
    ['contested occupied', '3', '2', ownershipStatusLabel(true, true), ''],
    ['contested', '9', '9', ownershipStatusLabel(true, false), ''],
    ['occupied', '8', '8', ownershipStatusLabel(false, true), ''],
  ]);
  const legend = [...on.el.querySelectorAll('.map-ownership-key li')];
  assert.equal(legend[2].textContent, `${CONTESTED_MARK} Contested`);
  assert.equal(legend[2].querySelector('[aria-hidden="true"]').textContent, CONTESTED_MARK);
  assert.equal(legend[3].textContent, `${OCCUPIED_MARK} Occupied`);
  await on.close();
  const low = await mountOverlay(true, atWar, { lowGraphics: true });
  const lowMarks = [...low.el.querySelectorAll('span[data-status]')];
  assert.equal(low.el.querySelector('.map-ownership').dataset.lowGraphics, 'true');
  assert.ok(lowMarks.every(c => c.textContent.includes('Contested') || c.textContent.includes('Occupied')) && lowMarks.every(c => !c.style.backgroundColor));
  assert.ok([...low.el.querySelectorAll('span[data-nation]')].every(c => !c.style.backgroundColor && c.textContent));
  await low.close();
  window.sessionStorage.clear();
});

const base = { x: 0, y: 0, zone: 'wildlands', owner: null, terrain: 'plains', resource: null, feature: null };
const names = { kindle: 'Kindle Republic' };
test('inspector: Unclaimed stays on Owner; Status is only contested, occupied, or both, and Defense value stays last', () => {
  assert.deepEqual(squareInspection(base, names).map(([k]) => k), ['Zone', 'Owner', 'Terrain', 'Resource', 'Acquisition']);
  assert.equal(squareInspection(base, names).find(([k]) => k === 'Owner')[1], 'Unclaimed');
  assert.equal(squareInspection({ ...base, owner: 'kindle' }, names, { contested: false, occupied: false }).some(([k]) => k === 'Status'), false);
  const contested = squareInspection(base, names, { contested: true, occupied: false });
  assert.equal(contested.find(([k]) => k === 'Owner')[1], 'Unclaimed');
  assert.deepEqual(contested.find(([k]) => k === 'Status'), ['Status', ownershipStatusLabel(true, false)]);
  const both = squareInspection({ ...base, owner: 'kindle', terrainBonusPct: 10, fortificationBonusPct: 25, defenseBonusPct: 35 }, names, { contested: true, occupied: true });
  assert.deepEqual(both.map(([k]) => k), ['Zone', 'Owner', 'Status', 'Terrain', 'Resource', 'Acquisition', 'Defense value']);
  assert.deepEqual(both.find(([k]) => k === 'Status'), ['Status', ownershipStatusLabel(true, true)]);
  assert.equal(both.find(([k]) => k === 'Owner')[1], 'Kindle Republic');
  assert.deepEqual(squareInspection({ ...base, owner: 'korund' }, names, { contested: false, occupied: true }).find(([k]) => k === 'Status'), ['Status', ownershipStatusLabel(false, true)]);
});

const squares = { width: 2, height: 1, squares: [base, { ...base, x: 1, y: 0, zone: 'frontier', owner: 'kindle', terrainBonusPct: 0, fortificationBonusPct: 25, defenseBonusPct: 25 }] };
async function mountZones(ownership, status = 200) {
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (String(url).includes('/ownership')) return new Response(JSON.stringify(ownership), { status });
    if (String(url).includes('/squares')) return new Response(JSON.stringify(squares), { status: 200 });
    return new Response('null', { status: 200 });
  };
  const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
  await act(async () => root.render(React.createElement(WorldZones, { nationNames: names })));
  return { el, calls, close: () => act(async () => root.unmount()) };
}
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
const showZones = async el => {
  const box = el.querySelector('input[type="checkbox"]');
  if (!box.checked) { await act(async () => box.click()); await flush(); }
};
const pick = async (el, x) => {
  await showZones(el);
  const button = [...el.querySelectorAll('button')].find(b => b.getAttribute('aria-label')?.startsWith(`Square ${x}, 0`));
  await act(async () => button.click());
  await flush(); await flush();
};

test('inspector reads GET /api/world/ownership and skips Status when those keys are absent', async () => {
  const hidden = await mountZones({ error: 'Not found.' }, 404);
  await pick(hidden.el, 0);
  assert.ok(hidden.calls.includes('/api/world/ownership'));
  assert.equal(hidden.calls.filter(u => u === '/api/world/squares').length, 1);
  assert.equal(hidden.el.querySelector('.inspector dt') && [...hidden.el.querySelectorAll('.inspector dt')].some(dt => dt.textContent === 'Status'), false);
  assert.deepEqual(rowsOf(hidden.el).find(([k]) => k === 'Owner'), ['Owner', 'Unclaimed']);
  await hidden.close();
  const warOff = await mountZones({ width: 2, height: 1, cells: [], totals: [] });
  await pick(warOff.el, 1);
  assert.equal([...warOff.el.querySelectorAll('.inspector dt')].some(dt => dt.textContent === 'Status'), false);
  assert.deepEqual(rowsOf(warOff.el).map(([k]) => k), ['Zone', 'Owner', 'Terrain', 'Resource', 'Acquisition', 'Defense value']);
  await warOff.close();
  const on = await mountZones({ contested: [[0, 0], [1, 0]], occupied: [[1, 0]] });
  await showZones(on.el);
  assert.equal(on.calls.some(u => u.includes('/ownership')), false, 'no ownership read until a square is open');
  await pick(on.el, 0);
  assert.deepEqual(rowsOf(on.el).find(([k]) => k === 'Status'), ['Status', ownershipStatusLabel(true, false)]);
  assert.deepEqual(rowsOf(on.el).find(([k]) => k === 'Owner'), ['Owner', 'Unclaimed']);
  const before = on.calls.filter(u => u.includes('/ownership')).length;
  await pick(on.el, 1);
  assert.equal(on.calls.filter(u => u.includes('/ownership')).length, before, 'one ownership read is reused');
  assert.deepEqual(rowsOf(on.el).map(([k]) => k), ['Zone', 'Owner', 'Status', 'Terrain', 'Resource', 'Acquisition', 'Defense value']);
  assert.deepEqual(rowsOf(on.el).find(([k]) => k === 'Status'), ['Status', ownershipStatusLabel(true, true)]);
  assert.deepEqual(rowsOf(on.el).find(([k]) => k === 'Owner'), ['Owner', 'Kindle Republic']);
  await on.close();
});
