/** #1699: the square inspector GETs /api/world/registry only when useAuth().isSignedIn. Signed out, listing stays null. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import * as labels from '../lib/map-zone-labels.ts';
import { mutantTree } from './helpers/mutant-tree.mjs';
const require = createRequire(import.meta.url);
const read = () => readFileSync(new URL('../app/world-zones.tsx', import.meta.url), 'utf8');
let signedIn = false;
const w = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: w, document: w.document, sessionStorage: w.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true });
const React = require('react'), { createRoot } = require('react-dom/client'), { act } = React;
const mod = { exports: {} };
new Function('exports', 'require', 'module', ts.transpileModule(read(), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText)(mod.exports, name => {
  if (name === '@/lib/land-copy') return { zoneTooltips: {} };
  if (name === '@/lib/map-zone-labels') return labels;
  if (name === '@/lib/map-ownership') return require('../lib/map-ownership.ts');
  if (name === './world-zones.module.css') return { __esModule: true, default: new Proxy({}, { get: (_, k) => String(k) }) };
  if (name === './report-button') return { ReportButton: () => null };
  if (name === '@clerk/nextjs') return { useAuth: () => ({ isSignedIn: signedIn }) };
  return require(name);
}, mod);
const { WorldZones } = mod.exports;
const squares = { width: 6, height: 5, squares: [{ x: 5, y: 4, zone: 'wildlands', owner: null, terrain: 'plains', resource: null, feature: null }] };
const registryOf = calls => calls.filter(url => url.includes('/api/world/registry'));
async function selectSquare() {
  const calls = [];
  globalThis.fetch = async url => { calls.push(String(url)); return new Response(JSON.stringify(String(url).includes('/squares') ? squares : { contested: [], occupied: [] }), { status: 200 }); };
  const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
  const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
  await act(async () => root.render(React.createElement(WorldZones))); await flush();
  const box = el.querySelector('input[type="checkbox"]'); if (!box.checked) { await act(async () => box.click()); await flush(); }
  const button = [...el.querySelectorAll('button')].find(node => node.getAttribute('aria-label')?.startsWith('Square 5, 4'));
  assert.ok(button); await act(async () => button.click()); await flush(); await flush();
  return { calls, inspector: el.querySelector('[aria-label="Square inspector"]'), poster: el.querySelector('.inspector p'), close: () => act(async () => { root.unmount(); el.remove(); }) };
}
describe('#1699 visitor registry fetch', { concurrency: false }, () => {
  test('signed-out visitor: selecting a square does not fetch /api/world/registry', async () => {
    signedIn = false; const view = await selectSquare();
    try { assert.ok(view.inspector); assert.deepEqual(registryOf(view.calls), []); assert.ok(view.poster === null); }
    finally { await view.close(); }
  });
  test('signed-in viewer: selecting a square fetches /api/world/registry once for that x and y', async () => {
    signedIn = true; const view = await selectSquare();
    try { assert.ok(view.inspector); assert.deepEqual(registryOf(view.calls), ['/api/world/registry?x=5&y=4']); }
    finally { await view.close(); }
  });
  test('removing the isSignedIn guard from the registry effect fails the visitor check', () => {
    assert.match(read(), /useEffect\(\(\) => \{\s*if \(!selected \|\| !isSignedIn\) return;[\s\S]*?\/api\/world\/registry\?x=\$\{selected\.x\}&y=\$\{selected\.y\}[\s\S]*?\}, \[selected, isSignedIn\]\)/);
    const tree = mutantTree();
    try {
      const restore = tree.mutate('app/world-zones.tsx', 'if (!selected || !isSignedIn) return;', 'if (!selected) return;');
      try { const result = tree.run(['tests/world-zones-visitor-registry-1699.test.mjs'], 'signed-out visitor'); assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`); }
      finally { restore(); }
    } finally { tree.close(); }
  });
});
