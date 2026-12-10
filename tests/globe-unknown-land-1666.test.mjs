/** #1666 (docs §22.7, §23.1): a fogged squares body draws non-interactive Unknown land on the globe for every missing cell.
 *  Reuses HARIMU_KORUND_MAP_FOG_ENABLED via fogged:true. No new flag, no UI_PACK, no migration, no overlay-route change. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const read = file => readFileSync(file, 'utf8');
const js = ts.transpileModule(read('app/globe-unknown-land.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', js)(mod.exports, require, mod);
const { GlobeUnknownLand, unknownLandHoles, UNKNOWN_LAND, unknownLandFill } = mod.exports;
const { projectOwnershipCells } = require('../lib/globe-mapping.ts');
const THREE = require('three');

const w = new Window({ url: 'http://localhost/', width: 800, height: 600 });
globalThis.window = w; globalThis.document = w.document; globalThis.HTMLElement = w.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react'); const { createRoot } = require('react-dom/client'); const { act } = React;
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
const within = async (ms, run) => {
  let timer;
  try { return await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms); })]); }
  finally { clearTimeout(timer); }
};
const reactProps = node => {
  const key = Object.getOwnPropertyNames(node).find(name => name.startsWith('__reactProps$'));
  assert.equal(typeof key, 'string', 'rendered cell is missing React props');
  return node[key];
};
const square = (x, y, extra = {}) => ({ x, y, zone: 'wildlands', owner: 'korund', terrain: 'mountains', resource: 'ore', feature: null, ...extra });

async function mount(body, { status = 200 } = {}) {
  document.body.replaceChildren();
  const calls = [];
  globalThis.fetch = async url => { calls.push(String(url)); return new Response(status === 200 ? JSON.stringify(body) : 'no', { status }); };
  const el = document.createElement('div'); el.className = 'game-viewport'; document.body.appendChild(el); const root = createRoot(el);
  let bump = () => {};
  function Box() { const [, setN] = React.useState(0); bump = () => setN(v => v + 1); return React.createElement(GlobeUnknownLand); }
  await act(async () => { root.render(React.createElement(Box)); });
  await flush(); await flush();
  return { el, calls, bump: () => act(async () => bump()), close: () => act(async () => { root.unmount(); el.remove(); }) };
}
const markersOf = el => [...el.querySelectorAll('.map-unknown > span[data-x]')];

describe('#1666 globe unknown land', { concurrency: false }, () => {
  test('fogged:true draws a marker for every missing cell, including (22, 6), and not for the Korund capital or its neighbours', async () => {
    const visible = [];
    for (let y = 3; y <= 5; y++) for (let x = 17; x <= 19; x++) visible.push(square(x, y, { zone: 'heartland', feature: x === 18 && y === 4 ? 'capital' : null, terrain: 'glacier-pass', resource: 'emberstone' }));
    const body = { width: 30, height: 24, fogged: true, squares: visible };
    assert.equal(unknownLandHoles(body).length, 30 * 24 - visible.length);
    assert.equal(unknownLandHoles(body).some(([x, y]) => x === 22 && y === 6), true);
    assert.equal(unknownLandHoles(body).some(([x, y]) => x === 18 && y === 4), false);
    const view = await mount(body);
    assert.equal(view.calls.length, 1);
    assert.equal(view.calls[0].includes('/api/world/squares'), true);
    assert.equal(view.calls.some(url => /ownership|resources|unrest/.test(url)), false);
    await view.bump(); await flush();
    assert.equal(view.calls.length, 1, 'one read per mount');
    const layer = view.el.querySelector('.map-unknown');
    assert.ok(layer !== null);
    assert.equal(layer.dataset.width, '30'); assert.equal(layer.dataset.height, '24');
    const markers = markersOf(view.el);
    assert.equal(markers.length, 30 * 24 - visible.length);
    const at = (x, y) => markers.find(node => node.dataset.x === String(x) && node.dataset.y === String(y));
    assert.ok(at(22, 6) !== undefined, 'distance 2 is Unknown land');
    assert.ok(at(0, 0) !== undefined);
    for (const cell of visible) assert.ok(at(cell.x, cell.y) === undefined, `visible square ${cell.x},${cell.y} was marked unknown`);
    const html = layer.innerHTML;
    for (const leaked of ['korund', 'heartland', 'glacier-pass', 'emberstone', 'capital', 'data-zone', 'data-nation', 'data-resource', 'data-status']) {
      assert.equal(html.includes(leaked), false, leaked);
    }
    const legend = view.el.querySelector('.map-unknown-legend');
    assert.ok(legend !== null);
    assert.equal(view.el.querySelectorAll('.map-unknown-legend').length, 1);
    assert.equal(legend.textContent, UNKNOWN_LAND);
    assert.equal(legend.querySelector('span').getAttribute('aria-hidden'), 'true');
    await view.close();
  });

  test('markers are not controls: no click, role, or tab stop', async () => {
    const revealed = square(2, 1, { zone: 'frontier', feature: 'capital', terrain: 'peaks', resource: 'grain' });
    const view = await mount({ width: 3, height: 2, fogged: true, squares: [revealed] });
    const markers = markersOf(view.el);
    assert.equal(markers.length, 5);
    assert.equal(view.el.querySelectorAll('.map-unknown button').length, 0);
    for (const hole of markers) {
      const props = reactProps(hole);
      assert.equal(hole.tagName, 'SPAN');
      assert.equal(hole.hidden, true, 'hidden until projectOwnershipCells places it');
      assert.equal(hole.textContent, '', 'the words do not fit in the 14px cell');
      // #1673: aria-hidden only while the cell is not focusable or interactive (no tabIndex, role, or click handler).
      assert.equal(hole.getAttribute('aria-hidden'), 'true');
      assert.equal(hole.getAttribute('aria-label'), null);
      assert.equal(typeof props.onClick, 'undefined');
      assert.equal(hole.onclick, null);
      assert.equal(props.onKeyDown ?? null, null);
      assert.equal(props.role ?? null, null);
      assert.equal(hole.getAttribute('role'), null);
      assert.equal(props.tabIndex ?? null, null);
      assert.equal(hole.getAttribute('tabindex'), null);
      assert.equal(hole.tabIndex, -1);
      assert.equal(hole.style.pointerEvents, 'none');
      assert.equal(hole.style.backgroundColor, unknownLandFill);
      assert.deepEqual(Object.keys(hole.dataset).sort(), ['x', 'y']);
      for (const name of ['data-zone', 'data-nation', 'data-resource', 'data-terrain', 'data-status', 'terrain']) assert.equal(hole.getAttribute(name), null);
      await within(1000, () => act(async () => { hole.click(); }));
    }
    assert.equal(view.calls.length, 1, 'clicking Unknown land reads nothing else');
    await view.close();
  });

  test('elementFromPoint on a placed marker hits the globe, not the marker, and misses the legend centre', async t => {
    let browser;
    try { browser = await chromium.launch({ executablePath: '/opt/google/chrome/chrome', args: ['--disable-gpu', '--disable-dev-shm-usage', '--no-sandbox'] }); }
    catch { try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); } }
    const css = read('app/game-shell.css');
    const html = `<!doctype html><html style="--text-scale:1"><head><style>${css}</style></head><body><div class="game-viewport" style="position:relative;width:400px;height:300px"><button id="under" type="button" style="position:absolute;left:70px;top:70px;width:60px;height:60px">globe</button><div class="map-unknown" data-width="3" data-height="2"><p class="map-unknown-legend"><span aria-hidden="true" style="background:#d8d4cc"></span>Unknown land</p><span id="marker" data-x="0" data-y="0" aria-hidden="true" style="left:90px;top:90px;background:#d8d4cc;pointer-events:none"></span></div></div><script>document.getElementById('under').addEventListener('click', () => { window.__hit = 'under'; });</script></body></html>`;
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent(html, { waitUntil: 'load' });
      const hit = await page.evaluate(() => {
        const marker = document.getElementById('marker');
        const under = document.getElementById('under');
        const legend = document.querySelector('.map-unknown-legend');
        const box = marker.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const target = document.elementFromPoint(x, y);
        const legendBox = legend.getBoundingClientRect();
        const lx = legendBox.left + legendBox.width / 2, ly = legendBox.top + legendBox.height / 2;
        const legendTarget = document.elementFromPoint(lx, ly);
        const onLegend = !!(legendTarget && (legendTarget === legend || legend.contains(legendTarget)));
        return {
          onUnder: target === under, onMarker: target === marker, id: target && target.id ? target.id : '', tag: target ? target.tagName : '',
          width: box.width, height: box.height, x, y,
          legendWidth: legendBox.width, legendHeight: legendBox.height, lx, ly, onLegend,
          legendInView: lx >= 0 && ly >= 0 && lx <= window.innerWidth && ly <= window.innerHeight,
          legendHit: legendTarget ? (legendTarget.id || legendTarget.className || legendTarget.tagName) : '',
        };
      });
      assert.equal(hit.width, 14); assert.equal(hit.height, 14);
      assert.equal(hit.onMarker, false);
      assert.equal(hit.onUnder, true, JSON.stringify(hit));
      assert.ok(hit.legendWidth > 0 && hit.legendHeight > 0, JSON.stringify(hit));
      assert.equal(hit.legendInView, true, JSON.stringify(hit));
      assert.equal(hit.onLegend, false, JSON.stringify(hit));
      await page.mouse.click(hit.x, hit.y);
      assert.equal(await page.evaluate(() => window.__hit), 'under');
      await page.close();
    } finally { await browser.close(); }
  });

  test('fogged:false, an absent fogged key on a short list, and a failed read draw nothing', async () => {
    const short = { width: 3, height: 2, squares: [square(0, 0)] };
    assert.equal(unknownLandHoles(short).length, 0, 'an absent fogged key is not fog');
    assert.equal(unknownLandHoles({ ...short, fogged: false }).length, 0);
    assert.equal(unknownLandHoles({ ...short, fogged: true }).length, 5);
    const absent = await mount(short);
    assert.ok(absent.el.querySelector('.map-unknown') === null);
    assert.equal(absent.el.textContent.includes(UNKNOWN_LAND), false);
    assert.equal(absent.calls.length, 1);
    await absent.close();
    const off = await mount({ ...short, fogged: false });
    assert.ok(off.el.querySelector('.map-unknown') === null);
    assert.equal(off.el.textContent.includes(UNKNOWN_LAND), false);
    await off.close();
    const failed = await mount(short, { status: 500 });
    assert.ok(failed.el.querySelector('.map-unknown') === null);
    assert.equal(failed.calls.length, 1);
    await failed.close();
  });

  test('far-side cells are culled by projectOwnershipCells, and the viewport places .map-unknown on that path', () => {
    const group = new THREE.Group(); group.updateMatrixWorld();
    const camera = new THREE.OrthographicCamera(-16, 16, 12, -12, .1, 120);
    camera.position.set(0, 0, 25); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const project = cells => projectOwnershipCells({ width: 30, height: 24 }, cells, group, camera, { w: 800, h: 600 }, new THREE.Vector3());
    const [front] = project([[14, 11]]); const [back] = project([[0, 11]]);
    assert.equal(front.hidden, false, 'facing square shown');
    assert.equal(back.hidden, true, 'back hemisphere hidden');
    const vp = read('app/game-viewport.tsx');
    const draw = vp.slice(vp.indexOf('const draw = () => {'), vp.indexOf('renderer.render(scene, camera);'));
    assert.match(draw, /\.map-ownership, \.map-resources, \.map-unknown/);
    assert.match(draw, /projectOwnershipCells\(/);
    assert.match(draw, /querySelectorAll<HTMLElement>\('span\[data-x\]'\)/);
    assert.match(draw, /spans\[i\]\.hidden = spot\.hidden/);
    assert.equal(vp.match(/\.map-unknown/g).length, 1);
    assert.match(vp, /\{mode === 'world' \? <GlobeUnknownLand \/> : null\}/);
    assert.equal(vp.match(/GlobeUnknownLand/g).length, 2);
    assert.equal(draw.includes("mode === 'world'"), true, 'city mode does not place the layer');
    const css = read('app/game-shell.css');
    assert.match(css, /\.map-unknown>span\{[^}]*width:calc\(14px \* var\(--text-scale, 1\)\)/);
    assert.match(css, /\.map-unknown>span\{[^}]*height:calc\(14px \* var\(--text-scale, 1\)\)/);
    assert.match(css, /\.map-unknown>span\{[^}]*background:#d8d4cc/);
    assert.match(css, /\.map-unknown\{[^}]*pointer-events:none/);
    assert.match(css, /\.map-unknown-legend\{/);
    // #1673: pointer-events inherits from .map-unknown, so computed style cannot see a missing legend declaration.
    assert.match(css, /\.map-unknown-legend\{[^}]*pointer-events:none/);
    assert.match(read('app/world-zones.tsx'), /export const unknownLandFill = '#d8d4cc'/);
    assert.match(read('app/world-zones.tsx'), /export const UNKNOWN_LAND = 'Unknown land'/);
    assert.equal(unknownLandFill, '#d8d4cc');
    assert.equal(UNKNOWN_LAND, 'Unknown land');
    assert.match(read('lib/map-overlays.ts'), /\{ id: 'fog', label: 'Fog', reason: 'Not available yet\. Fog of war is not built\.' \}/);
    assert.match(read('app/map-overlays.tsx'), /aria-disabled="true"/);
    assert.match(read('app/globe-unknown-land.tsx'), /fetch\('\/api\/world\/squares'\)/);
    assert.doesNotMatch(read('app/globe-unknown-land.tsx'), /process\.env|flagOn|HARIMU_MAP_OVERLAYS|HARIMU_UI_PACK|\/api\/world\/(ownership|resources|unrest)/);
    assert.doesNotMatch(read('app/api/world/squares/route.ts'), /map-unknown|Unknown land/);
    assert.doesNotMatch(read('app/api/world/ownership/route.ts'), /map-unknown|Unknown land/);
  });
});
