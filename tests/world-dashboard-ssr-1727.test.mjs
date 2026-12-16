/** #1727: /world server-renders the #1728 snapshot (UI_PACK 86 on, GRAY 131 on) so the first HTML has the world
 *  without JavaScript. Snapshot flag off or a thrown read is one plain unavailable line. UI pack off stays notFound(),
 *  byte-identical unset vs "false", and does not read. No new flag. Header and nav in world-dashboard.tsx stay put. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { flagOn } from '../lib/flag-pack.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const unavailable = 'World data is unavailable right now.';
const env = {};
globalThis.__worldPage = {
  env,
  getDatabase() { throw new Error('getDatabase was not set'); },
  worldSnapshotEnabled(value) { return flagOn(value, 'HARIMU_WORLD_SNAPSHOT_ENABLED'); },
  readWorldSnapshot() { throw new Error('readWorldSnapshot was not set'); },
};

let pagePromise;
function pageModule() {
  pagePromise ??= (async () => {
    const { build } = await import('esbuild');
    const out = await build({
      stdin: { contents: `export { default } from ${JSON.stringify(join(root, 'app/world/page.tsx'))};`, resolveDir: root, loader: 'tsx' },
      bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', packages: 'external',
      alias: { '@': root },
      plugins: [{
        name: 'world-page-1727',
        setup(build) {
          const stub = (path, contents) => build.onLoad({ filter: /.*/, namespace: path }, () => ({ contents, loader: 'js' }));
          const isDb = path => /(?:^|\/)lib\/db(?:\.ts)?$/.test(path) || path === '@/lib/db' || path === '@/lib/db.ts';
          const isSnap = path => /(?:^|\/)lib\/world-snapshot(?:\.ts)?$/.test(path) || path === '@/lib/world-snapshot' || path === '@/lib/world-snapshot.ts';
          build.onResolve({ filter: /.*/ }, args => {
            if (args.path === 'cloudflare:workers') return { path: 'cf', namespace: 'cf' };
            if (isDb(args.path)) return { path: 'db', namespace: 'db' };
            if (isSnap(args.path)) return { path: 'snap', namespace: 'snap' };
            if (args.path.endsWith('.css')) return { path: 'css', namespace: 'css' };
            return null;
          });
          stub('cf', 'export const env = globalThis.__worldPage.env;');
          stub('db', 'export function getDatabase(){ return globalThis.__worldPage.getDatabase(); }');
          stub('snap', 'export function worldSnapshotEnabled(env){ return globalThis.__worldPage.worldSnapshotEnabled(env); } export function readWorldSnapshot(db, env){ return globalThis.__worldPage.readWorldSnapshot(db, env); }');
          stub('css', '');
        },
      }],
      logLevel: 'silent',
    });
    const require = createRequire(import.meta.url);
    const code = out.outputFiles[0].text.replace(/from "([^".][^"]*)"/g, (_, spec) => `from ${JSON.stringify(pathToFileURL(require.resolve(spec)).href)}`);
    return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  })();
  return pagePromise;
}

const savedDashboard = process.env.NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD;
function setDashboard(value) {
  if (value === undefined) delete process.env.NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD;
  else process.env.NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD = value;
}
function resetBindings() {
  for (const key of Object.keys(env)) delete env[key];
  setDashboard(savedDashboard);
}
async function render() {
  const { default: WorldPage } = await pageModule();
  const { renderToStaticMarkup } = await import('react-dom/server');
  return renderToStaticMarkup(await WorldPage());
}
let queue = Promise.resolve();
function serial(name, fn) {
  test(name, async t => {
    const previous = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    await previous;
    try { resetBindings(); await fn(t); }
    finally { resetBindings(); release(); }
  });
}

test('pins: notFound stays first, no new flag, no self-fetch, header file has no unavailable branch', () => {
  const page = read('app/world/page.tsx'), client = read('app/world/world-dashboard.tsx'), dash = read('lib/world-dashboard.ts'), snap = read('lib/world-snapshot.ts');
  const gate = 'if (!worldDashboardEnabled()) notFound();';
  assert.ok(page.indexOf(gate) > page.indexOf('export default async function WorldPage'));
  assert.ok(page.indexOf(gate) < page.indexOf('worldSnapshotEnabled(env)'));
  assert.ok(page.indexOf(gate) < page.indexOf('readWorldSnapshot('));
  assert.ok(page.indexOf('initial={snap}') > page.indexOf('readWorldSnapshot('));
  assert.ok(page.indexOf('{worldDashboardUnavailable}') > page.indexOf(gate));
  assert.ok(page.indexOf("export const dynamic = 'force-dynamic'") >= 0);
  assert.equal(page.indexOf('fetch('), -1, 'the server page does not self-fetch');
  assert.equal(page.indexOf('HARIMU_WORLD_SNAPSHOT_ENABLED'), -1, 'the page uses the existing helper, not a new flag name');
  assert.ok(dash.indexOf(unavailable) >= 0);
  assert.ok(snap.indexOf("export const WORLD_SNAPSHOT_FLAG = 'HARIMU_WORLD_SNAPSHOT_ENABLED'") >= 0);
  assert.equal(client.indexOf(unavailable), -1, 'unavailable state stays out of the header/nav component');
  assert.equal(client.indexOf('worldDashboardUnavailable'), -1);
  assert.deepEqual([...client.matchAll(/fetch\('([^']+)'/g)].map(match => match[1]), ['/api/world/snapshot']);
});

serial('SSR HTML contains the snapshot when UI pack and GRAY 131 are on', async t => {
  for (const backend of ['sqlite', 'postgres']) {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    const lib = await r.importModule('lib/world-snapshot.ts');
    setDashboard('true');
    Object.assign(env, { HARIMU_WORLD_SNAPSHOT_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_DIPLOMACY_ENABLED: 'true', HARIMU_SPARK_SUPPLY_ENABLED: 'true' });
    globalThis.__worldPage.worldSnapshotEnabled = lib.worldSnapshotEnabled;
    globalThis.__worldPage.readWorldSnapshot = lib.readWorldSnapshot;
    globalThis.__worldPage.getDatabase = () => r.db;
    const snap = await lib.readWorldSnapshot(r.db, env);
    const html = await render();
    const kindle = snap.nations.find(nation => nation.id === 'kindle');
    assert.equal(kindle.fogged, undefined);
    assert.ok(html.indexOf(kindle.name) >= 0, backend);
    assert.ok(html.indexOf(`Day ${snap.gameDay}`) >= 0, backend);
    assert.ok(html.indexOf('As of ') >= 0, backend);
    assert.ok(html.indexOf('Fogged') >= 0, `${backend}: Korund's fogged stability is in the first HTML`);
    assert.ok(html.indexOf('Coming soon') >= 0, backend);
    assert.ok(html.indexOf(`World map, ${snap.map.width} by ${snap.map.height} squares`) >= 0, backend);
    assert.equal(html.indexOf('Loading the world'), -1, `${backend}: no-JS HTML is not the client loading shell`);
    assert.equal(html.indexOf(unavailable), -1, backend);
  }
});

serial('unavailable state when the snapshot read throws', async () => {
  setDashboard('true');
  env.HARIMU_WORLD_SNAPSHOT_ENABLED = 'true';
  globalThis.__worldPage.worldSnapshotEnabled = value => flagOn(value, 'HARIMU_WORLD_SNAPSHOT_ENABLED');
  globalThis.__worldPage.readWorldSnapshot = () => { throw new Error('db down'); };
  let opened = false;
  globalThis.__worldPage.getDatabase = () => { opened = true; return {}; };
  const html = await render();
  assert.equal(opened, true, 'the read is attempted when the snapshot flag is on');
  assert.ok(html.indexOf(unavailable) >= 0, html);
  assert.equal(html.indexOf('Loading the world'), -1, html);
  assert.equal(html.indexOf('Kindle Republic'), -1, html);
});

const downDatabase = () => ({ prepare() { const fail = async () => { throw new Error('db down'); }; return { all: fail, first: fail, run: fail, bind() { return this; } }; } });

serial('real snapshot builder throw is the same unavailable state', async t => {
  const r = await localRuntime();
  t.after(() => r.close());
  const lib = await r.importModule('lib/world-snapshot.ts');
  setDashboard('true');
  env.HARIMU_WORLD_SNAPSHOT_ENABLED = 'true';
  globalThis.__worldPage.worldSnapshotEnabled = lib.worldSnapshotEnabled;
  globalThis.__worldPage.readWorldSnapshot = lib.readWorldSnapshot;
  globalThis.__worldPage.getDatabase = downDatabase;
  await assert.rejects(() => lib.readWorldSnapshot(downDatabase(), env), /db down/);
  const html = await render();
  assert.ok(html.indexOf(unavailable) >= 0, html);
  assert.equal(html.indexOf('Loading the world'), -1, html);
  assert.equal(html.indexOf('Kindle Republic'), -1, html);
});

serial('unavailable state when GRAY 131 is off and the UI pack is on', async () => {
  setDashboard('true');
  let reads = 0;
  globalThis.__worldPage.worldSnapshotEnabled = value => flagOn(value, 'HARIMU_WORLD_SNAPSHOT_ENABLED');
  globalThis.__worldPage.getDatabase = () => { reads += 1; throw new Error('snapshot flag off must not read'); };
  globalThis.__worldPage.readWorldSnapshot = () => { throw new Error('snapshot flag off must not build'); };
  delete env.HARIMU_WORLD_SNAPSHOT_ENABLED;
  const unset = await render();
  env.HARIMU_WORLD_SNAPSHOT_ENABLED = 'false';
  const off = await render();
  assert.equal(reads, 0, 'GRAY 131 off does not open the database');
  assert.equal(off, unset, 'unset and "false" render the same unavailable HTML');
  assert.ok(off.indexOf(unavailable) >= 0, off);
  assert.equal(off.indexOf('Loading the world'), -1, off);
  assert.equal(off.indexOf('Kindle Republic'), -1, off);
  assert.equal(flagOn({ HARIMU_WORLD_SNAPSHOT_ENABLED: 'true' }, 'HARIMU_WORLD_SNAPSHOT_ENABLED'), true, 'the on value is still reachable');
});

serial('UI pack off is byte-identical notFound for unset and false, with no snapshot read', async () => {
  const { notFound } = createRequire(import.meta.url)('next/navigation');
  let direct;
  try { notFound(); } catch (error) { direct = error; }
  env.HARIMU_WORLD_SNAPSHOT_ENABLED = 'true';
  let reads = 0;
  globalThis.__worldPage.getDatabase = () => { reads += 1; throw new Error('UI pack off must not read'); };
  globalThis.__worldPage.readWorldSnapshot = () => { throw new Error('UI pack off must not build'); };
  const thrown = async value => {
    setDashboard(value);
    const { default: WorldPage } = await pageModule();
    try { await WorldPage(); } catch (error) { return error; }
    return null;
  };
  const unset = await thrown(undefined), off = await thrown('false');
  assert.equal(reads, 0);
  assert.ok(unset && off);
  assert.equal(unset.message, direct.message);
  assert.equal(off.message, direct.message);
  assert.equal(unset.digest, direct.digest);
  assert.equal(off.digest, direct.digest);
  assert.equal(off.digest, 'NEXT_HTTP_ERROR_FALLBACK;404');
  assert.equal(`${unset.message}\n${unset.digest}`, `${off.message}\n${off.digest}`, 'unset and "false" are the same notFound');
});

test('mutant: removing the unavailable branch fails the throw render', () => {
  const tree = mutantTree();
  try {
    const restore = tree.mutate('app/world/page.tsx', 'if (!snap) return <p className="world-dash">{worldDashboardUnavailable}</p>;\n  ', '');
    try {
      const result = tree.run(['tests/world-dashboard-ssr-1727.test.mjs'], 'unavailable state when the snapshot read throws');
      const output = `${result.stdout}\n${result.stderr}`;
      assert.notEqual(result.status, 0, `mutant survived:\n${output}`);
      assert.match(output, /not ok \d+ - unavailable state when the snapshot read throws/);
      assert.match(output, /Loading the world/, 'the broken page renders the loading shell');
    } finally { restore(); }
  } finally { tree.close(); }
});
