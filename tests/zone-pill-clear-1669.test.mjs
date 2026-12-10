/** #1669. The World preview pill must not cover the Zone checkbox. The markup is the real WorldZones toggle. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { Window } from 'happy-dom';
const require = createRequire(import.meta.url);
const React = require('react');
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

const lc = readFileSync('lib/land-copy.ts', 'utf8').replace("from './palace-coup-copy'", `from ${JSON.stringify(pathToFileURL(resolve('lib/palace-coup-copy.ts')).href)}`);
const lcPath = join(mkdtempSync(join(tmpdir(), 'zone-pill-1669-')), 'land-copy.ts');
writeFileSync(lcPath, lc);
const landCopy = await import(pathToFileURL(lcPath).href);
const js = ts.transpileModule(await read('app/world-zones.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', js)(mod.exports, name => {
  if (name === '@/lib/land-copy') return landCopy;
  if (name === '@/lib/map-zone-labels') return require('../lib/map-zone-labels.ts');
  if (name === './world-zones.module.css') return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
  if (name === '@/lib/map-zones') return {};
  if (name === '@/lib/map-ownership') return require('../lib/map-ownership.ts');
  if (name === './report-button') return { ReportButton: () => null };
  if (name === '@clerk/nextjs') return { useAuth: () => ({ isSignedIn: false }) };
  return require(name);
}, mod);

/** @param {boolean} on */
async function zonesMarkup(on) {
  const { WorldZones, zoneOverlayKey } = mod.exports;
  const window = new Window({ url: 'https://fixture.invalid/' });
  const squares = Array.from({ length: 48 }, (_, i) => ({ x: i % 8, y: (i / 8) | 0, zone: 'heartland', owner: null, terrain: 'plain', resource: null, feature: null }));
  const saved = { window: globalThis.window, document: globalThis.document, sessionStorage: globalThis.sessionStorage, fetch: globalThis.fetch, act: globalThis.IS_REACT_ACT_ENVIRONMENT };
  const fetch = async () => new Response(JSON.stringify({ width: 8, height: 6, squares }));
  Object.assign(globalThis, { window, document: window.document, sessionStorage: window.sessionStorage, fetch, IS_REACT_ACT_ENVIRONMENT: true });
  if (on) window.sessionStorage.setItem(zoneOverlayKey, '1');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const host = window.document.createElement('div');
  window.document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(React.createElement(WorldZones)));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const section = host.querySelector('section');
    assert.equal(section.classList.contains('world-zones-open'), on);
    assert.equal(section.querySelector('input').checked, on);
    return section.outerHTML;
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, saved);
    await window.happyDOM.close();
  }
}

test('the Zone toggle stays clear of the World preview pill, and 100% text does not scroll', async (t) => {
  const countryCss = await read('app/country-scene.module.css');
  assert.match(countryCss, /html\[data-harimu-text-scale="(?:125"\].*html\[data-harimu-text-scale="150|150"\].*html\[data-harimu-text-scale="125)"\].*\{bottom:calc\(var\(--context-height\) \+ var\(--nation-clock-clear\)\)\}/);
  assert.match(await read('app/world-zones.tsx'), /world-zones-open is an unscoped global targeted by country-scene\.module\.css/);
  assert.doesNotMatch(countryCss, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  const on = await zonesMarkup(true), off = await zonesMarkup(false);
  assert.match(on, /world-zones-open/);
  assert.doesNotMatch(off, /world-zones-open/);
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { return t.skip('playwright is not installed'); }
  let browser;
  try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); }
  catch { return t.skip('headless chromium is not installed'); }
  const unwrap = css => css.replace(/:global\(([^)]+)\)/g, '$1');
  const [shell, concept, zoom, cities, zonesCss] = await Promise.all(['app/game-shell.css', 'app/concept-chrome.css', 'app/zoom-path.css', 'app/nation-cities.css', 'app/world-zones.module.css'].map(read));
  const style = `*{box-sizing:border-box}html,body{height:100%;margin:0}body{font-family:Inter,ui-sans-serif,system-ui,sans-serif}${shell}${concept}${zoom}${cities}${unwrap(countryCss)}${zonesCss}`;
  const destination = `<section class="destination" aria-label="Travel destination"><h3>Tarrek Foundry</h3><p>An industrial city of brick foundries near the eastern lava fields.</p><p>Travel confirmation: 0 cost · instant arrival · home city unchanged.</p><button type="button">Travel to Tarrek Foundry</button><button type="button">Cancel</button></section>`;
  const pageHtml = (scale, zones, dest) => `<!doctype html><html style="--text-scale:${scale}" data-harimu-text-scale="${Math.round(scale * 100)}"><head><style>${style}</style></head><body><main class="harimu-game game-mode-city has-inspector game-rail-on game-zoom-on game-zoom-country game-concept-chrome game-place-nav" style="--text-scale:${scale}"><div class="game-stage game-country-stage"><div class="game-country-header"><nav class="game-zoom-path" aria-label="Zoom path"><a href="?view=world">World</a><span class="game-zoom-path-sep">&gt;</span><span aria-current="page">Kindle Republic</span></nav></div><section class="country bleed nation-map-bleed"><h2>Nation map</h2><p>Sample visit · no citizen changes. Free, instant travel within this nation · home city unchanged.</p><p>Current city: <strong>Forgehaven</strong> · Home city: <strong>Forgehaven</strong></p><div class="map nation-cities-map"><svg viewBox="0 0 100 100"></svg></div><small class="presence">Presence shows in your own nation</small><small class="lore">Static lore and illustrative geography · jobs and markets are shared. Presence is opt-in (90-second expiry, refreshed every 15 seconds, may include you).</small>${dest ? destination : ''}</section>${zones}</div><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div><nav class="citizen-dock" aria-label="Citizen communications"><button type="button">Chat</button><button type="button">News</button><button type="button">Civic inbox</button></nav></main></body></html>`;
  const reach = () => {
    const stage = document.querySelector('.game-country-stage');
    const label = document.querySelector('.zones label');
    const pill = document.querySelector('.concept-clock-trigger');
    const sb = stage.getBoundingClientRect();
    let box = label.getBoundingClientRect();
    if (box.bottom > sb.bottom) stage.scrollTop += box.bottom - sb.bottom;
    if (label.getBoundingClientRect().top < sb.top) stage.scrollTop += label.getBoundingClientRect().top - sb.top;
    box = label.getBoundingClientRect();
    const pb = pill.getBoundingClientRect();
    const input = label.querySelector('input'), ib = input.getBoundingClientRect();
    const target = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const hit = target === label || label.contains(target);
    const meets = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    return {
      scroll: stage.scrollHeight - stage.clientHeight, scrollTop: stage.scrollTop, hit, tag: target ? target.tagName : '', intersects: meets(box, pb), inputMeets: meets(ib, pb),
      open: document.querySelector('.zones').classList.contains('world-zones-open'),
      pillH: pb.height, gap: pb.top - box.bottom, stageBottom: Number.parseFloat(getComputedStyle(stage).bottom),
      label: { top: box.top, bottom: box.bottom, left: box.left, right: box.right },
      input: { top: ib.top, bottom: ib.bottom, left: ib.left, right: ib.right },
      pill: { top: pb.top, bottom: pb.bottom, left: pb.left, right: pb.right },
    };
  };
  try {
    const page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent(pageHtml(1, off, true), { waitUntil: 'load' });
    const fit = await page.evaluate(reach);
    assert.equal(fit.scroll, 0, JSON.stringify(fit));
    t.diagnostic(`100% dock-open scroll ${fit.scroll}`);
    const scalesRun = new Map();
    for (const [w, h] of [[1280, 800], [1440, 900]]) {
      const viewport = `${w}x${h}`, ran = new Set();
      scalesRun.set(viewport, ran);
      await page.setViewportSize({ width: w, height: h });
      for (const scale of [1, 1.25, 1.5]) {
        ran.add(scale);
        await page.setContent(pageHtml(scale, on, false), { waitUntil: 'load' });
        const laid = await page.evaluate(reach);
        assert.equal(laid.open, true, JSON.stringify({ w, scale }));
        assert.equal(laid.hit, true, JSON.stringify({ w, scale, tag: laid.tag, laid }));
        assert.equal(laid.tag === 'LABEL' || laid.tag === 'INPUT', true, laid.tag);
        if (w === 1280 && h === 800 && scale === 1) assert.equal(laid.inputMeets, false, `input ${JSON.stringify(laid.input)} pill ${JSON.stringify(laid.pill)}`);
        assert.equal(laid.intersects, false, JSON.stringify({ w, scale, laid }));
        t.diagnostic(`${w}x${h} ${scale} scroll ${laid.scroll} top ${laid.scrollTop} pillH ${laid.pillH} gap ${laid.gap} stageBottom ${laid.stageBottom} label ${JSON.stringify(laid.label)} input ${JSON.stringify(laid.input)} pill ${JSON.stringify(laid.pill)}`);
      }
    }
    for (const viewport of ['1280x800', '1440x900']) assert.deepEqual(scalesRun.get(viewport), new Set([1, 1.25, 1.5]), viewport);
    await page.close();
  } finally { await browser.close(); }
});
