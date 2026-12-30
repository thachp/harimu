/** #1727 K2: protocol/schemas/v1/http-routes.json maps HTTP schemas to their routes. No runtime code. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const base = 'protocol/schemas/v1';
const INDEX = `${base}/http-routes.json`;
const read = file => readFileSync(join(root, file), 'utf8');
const isFile = file => existsSync(join(root, file)) && statSync(join(root, file)).isFile();
const walk = dir => !existsSync(join(root, dir)) ? [] : readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(`${dir}/${e.name}`) : e.isFile() ? [`${dir}/${e.name}`] : []);
const index = JSON.parse(read(INDEX));
const entries = index.routes;
const shared = new Set(index.shared);
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const described = file => {
  let description = '';
  try { description = JSON.parse(read(`${base}/${file}`)).description ?? ''; } catch { /* Report the index requirement below. */ }
  const m = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s,?;#]+?)\.?(?=$|[\s?;#,])(.*)/s.exec(description);
  if (!m) return { schema: file, method: 'GET|POST', path: '/api/<path>', role: 'request|response' };
  const [, method, path, rest] = m;
  const role = method === 'GET' || /^\s+\d{3}\b/.test(rest) ? 'response' : 'request';
  return { schema: file, method, path, role };
};
const hint = file => `Add ${JSON.stringify(described(file))} to "routes" in ${INDEX} (verify it against the schema description and its test; add "actionGroup" if the route has grouped actions).`;
const fix = entry => `Correct the entry for ${entry?.schema} in ${INDEX}, or add ${JSON.stringify({ schema: entry?.schema ?? 'http/<name>.json', method: entry?.method ?? 'GET', path: entry?.path ?? '/api/<path>', role: entry?.role ?? 'response' })} to fix this mapping.`;
const allRoutes = entry => [entry, ...(entry.additionalRoutes ?? []).map(r => ({ ...entry, ...r }))];

test('every route-specific HTTP schema is indexed exactly once', () => {
  assert.ok(Array.isArray(entries), `Add a "routes" array to ${INDEX}, one entry per HTTP schema.`);
  assert.ok(Array.isArray(index.shared), `Add a "shared" array to ${INDEX} listing cross-route schemas such as http/error-envelope.json.`);
  const files = walk(`${base}/http`).map(f => relative(base, f));
  const failures = files.flatMap(file => {
    const count = entries.filter(e => e.schema === file).length;
    if (shared.has(file)) return count ? [`${file} is shared and also indexed. Remove its "routes" entry from ${INDEX}, or add it to "routes" and remove it from "shared".`] : [];
    if (count === 0) return [`${file} is missing from the index. ${hint(file)}`];
    if (count > 1) return [`${file} is indexed ${count} times. Keep one entry in ${INDEX} and add any other routes to its "additionalRoutes" array as [{"method":"GET","path":"/api/<path>","role":"response"}].`];
    return [];
  });
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('every indexed and shared schema exists', () => {
  const failures = [...entries.map(e => e.schema), ...shared].flatMap(file =>
    typeof file === 'string' && file.startsWith('http/') && normalize(file) === file && isFile(`${base}/${file}`) ? [] :
      [`${file} does not exist under ${base}/http/. Remove this entry from ${INDEX}, or add the schema file and its correct entry: ${JSON.stringify({ schema: file ?? 'http/<name>.json', method: 'GET', path: '/api/<path>', role: 'response' })}.`]);
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('entries match the method, path and role in each schema description', () => {
  const failures = [];
  for (const e of entries) {
    if (!isFile(`${base}/${e.schema}`)) continue;
    const file = e.schema;
    const unknown = Object.keys(e).filter(k => !['schema', 'method', 'path', 'role', 'actionGroup', 'additionalRoutes'].includes(k));
    if (unknown.length) failures.push(`${file} has unknown fields ${unknown.join(', ')}. ${fix(e)}`);
    if (e.additionalRoutes !== undefined && !Array.isArray(e.additionalRoutes)) {
      failures.push(`${file}: additionalRoutes must be an array. ${fix(e)}`); continue;
    }
    const routes = allRoutes(e);
    for (const r of routes) {
      if (!METHODS.includes(r.method) || typeof r.path !== 'string' || !/^\/[^?#\s]*$/.test(r.path) || !['request', 'response'].includes(r.role)
        || (r.actionGroup !== undefined && (typeof r.actionGroup !== 'string' || !r.actionGroup)))
        failures.push(`${file} has an invalid route ${JSON.stringify(r)}. ${fix(e)}`);
    }
    const expected = described(file);
    if (METHODS.includes(expected.method) && !routes.some(r => r.method === expected.method && r.path === expected.path && r.role === expected.role))
      failures.push(`${file} does not match its description. ${hint(file)} Remove or correct the existing entry.`);
    if (/^(GET|POST) \/api\/citizen /.test(JSON.parse(read(`${base}/${file}`)).description ?? '') && e.method === 'POST' && e.path === '/api/citizen' && !e.actionGroup)
      failures.push(`${file} needs an action group. Add "actionGroup" (for example "daily") to its entry in ${INDEX}.`);
  }
  assert.equal(failures.length, 0, failures.join('\n'));
});

const appHandlers = new Map();
for (const file of walk('app/api')) {
  if (!/\/route\.(?:ts|js|mjs)$/.test(file)) continue;
  const segments = dirname(file).split('/').slice(1).filter(s => !/^\(.+\)$/.test(s));
  appHandlers.set('/' + segments.join('/'), file);
}
function findApp(path) {
  if (appHandlers.has(path)) return appHandlers.get(path);
  const parts = path.split('/');
  for (const [pattern, file] of appHandlers) {
    if (!pattern.includes('[')) continue;
    const p = pattern.split('/');
    if (p.every((s, i) => /^\[\[?\.\.\.[^\]]+\]\]?$/.test(s) || (/^\[[^\]]+\]$/.test(s) ? Boolean(parts[i]) : s === parts[i]))) {
      const last = p.at(-1);
      if (last.startsWith('[[...')) return file;
      if (last.startsWith('[...') ? parts.length > p.length : parts.length === p.length) return file;
    }
  }
  return null;
}

// Worker routes compare url.pathname with a literal or an exported string constant.
const workerPaths = new Set();
for (const file of walk('worker').filter(f => /\.(?:ts|js|mjs)$/.test(f))) {
  const src = read(file);
  const imports = new Map();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g))
    for (const name of m[1].split(',').map(s => s.trim().replace(/^type\s+/, ''))) imports.set(name, normalize(join(dirname(file), m[2])));
  for (const m of src.matchAll(/\bpathname\s*===?\s*(?:(['"`])(\/[^'"`]*)\1|([A-Za-z_$][\w$]*))/g)) {
    if (m[2]) { workerPaths.add(m[2]); continue; }
    const target = imports.get(m[3]);
    const candidates = [file, ...(target ? [target, `${target}.ts`, `${target}.js`, `${target}.mjs`] : [])];
    for (const c of candidates.filter(isFile)) {
      const cnst = new RegExp(`\\bconst\\s+${m[3]}\\s*=\\s*['"\`](/[^'"\`]+)['"\`]`).exec(read(c));
      if (cnst) workerPaths.add(cnst[1]);
    }
  }
}

function exportedMethods(src) {
  const methods = new Set();
  const names = METHODS.join('|');
  for (const m of src.matchAll(new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function\\*?|const|let|var)\\s+(${names})\\b`, 'g'))) methods.add(m[1]);
  for (const m of src.matchAll(/\bexport\s*\{([^}]*)\}/g))
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).at(-1);
      if (METHODS.includes(name)) methods.add(name);
    }
  return methods;
}

test('every indexed path has a handler in app/api or worker serving its method', () => {
  const failures = [];
  const worker = read('worker/entry.ts');
  for (const e of entries) for (const r of allRoutes(e)) {
    const app = findApp(r.path);
    if (app) {
      const src = read(app);
      const methods = exportedMethods(src);
      if (!methods.has(r.method) && !/\bexport\s*\*/.test(src))
        failures.push(`${r.path}: ${app} exports ${[...methods].join(', ') || 'no HTTP methods'}, not ${r.method}. ${fix({ ...r, schema: e.schema, method: [...methods][0] ?? r.method })}`);
      continue;
    }
    const auth = /\bisBetterAuthPath\s*\(\s*url\.pathname\s*\)/.test(worker) && (r.path === '/api/auth' || r.path.startsWith('/api/auth/'));
    if (!workerPaths.has(r.path) && !auth)
      failures.push(`${r.path} has no handler in app/api/ or worker/. Remove the stale entry or add the correct mapping to ${INDEX}: ${JSON.stringify({ schema: e.schema, method: r.method, path: described(e.schema).path, role: r.role })}.`);
  }
  assert.equal(failures.length, 0, failures.join('\n'));
});
