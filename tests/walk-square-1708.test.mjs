/** #1708. Per-nation walk landmark, collision, and the controls hint. Refs #1708. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises'; import { fileURLToPath } from 'node:url'; import { build } from 'esbuild';
import { capitalProfiles } from '../lib/game-art.ts';
import { landmarkBlock, landmarkPieces, poleBlock, placeKit, placeNationIds, walkCamera } from '../lib/place-kits.ts';
import { residentSpots, stepWalk, walkHint, walkTalkPrompt } from '../lib/neighborhood-walk.ts';
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), root = fileURLToPath(new URL('..', import.meta.url));
const ids = [...placeNationIds], kinds = ['fountain', 'spire', 'forum', 'beacon'];
const today = (x, z, yaw, forward, strafe, houses, reach = 1.35) => {
  let nx = Math.max(-14, Math.min(14, x + (Math.sin(yaw) * forward - Math.cos(yaw) * strafe) * 0.16)), nz = Math.max(-14, Math.min(14, z + (Math.cos(yaw) * forward + Math.sin(yaw) * strafe) * 0.16));
  for (const house of houses) { const dx = nx - house.x, dz = nz - house.z, len = Math.hypot(dx, dz); if (len < reach) { nx = house.x + (len ? dx / len : 1) * reach; nz = house.z + (len ? dz / len : 0) * reach; } } return { x: nx, z: nz };
};
const extent = part => part.shape === 'cylinder' ? Math.hypot(part.x, part.z) + Math.max(part.sx, part.sz) : Math.hypot(Math.abs(part.x) + part.sx / 2, Math.abs(part.z) + part.sz / 2);
const lum = hex => { const n = Number.parseInt(hex.slice(1), 16), chans = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * chans[0] + 0.7152 * chans[1] + 0.0722 * chans[2]; };
const bundle = walk => build({ stdin: { resolveDir: root, loader: 'tsx', contents: `import { createRoot } from 'react-dom/client'; import { NeighborhoodWalk } from './app/neighborhood-walk.tsx'; globalThis.__mount = props => { const el = document.getElementById('root'); (globalThis.__root ??= createRoot(el)).render(<NeighborhoodWalk {...props} />); };` }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', target: 'es2022', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK': walk, 'process.env.NEXT_PUBLIC_HARIMU_DESKTOP_GATE': '"true"' }, banner: { js: 'var process = globalThis.process || { env: {} };' }, alias: { '@': root.replace(/\/$/, '') }, loader: { '.css': 'empty' } });
const [onBuilt, offBuilt] = await Promise.all([bundle('"true"'), bundle('"false"')]);
test('every nation has its capital landmark, the four kinds differ, and every piece stays under the camera', t => {
  assert.equal(walkCamera, 1.7); assert.equal(landmarkBlock.reach, 0.7);
  assert.deepEqual(ids.map(id => placeKit(id).landmark), ids.map(id => capitalProfiles[id].landmark));
  assert.deepEqual([...new Set(ids.map(id => capitalProfiles[id].landmark))].sort(), [...kinds].sort());
  const lists = kinds.map(kind => JSON.stringify(landmarkPieces(kind, capitalProfiles.kindle.palette)));
  assert.equal(new Set(lists).size, 4);
  for (const id of ids) {
    const profile = capitalProfiles[id], parts = landmarkPieces(profile.landmark, profile.palette);
    assert.ok(parts.length > 1, id);
    const top = Math.max(...parts.map(part => part.y + part.sy / 2)); assert.ok(top >= 1.45 && top < walkCamera, `${id} top ${top}`); t.diagnostic(`${id} ${profile.landmark} top ${top.toFixed(2)}`);
    for (const part of parts) { assert.ok(part.y + part.sy / 2 < walkCamera, `${id} ${part.y + part.sy / 2}`); assert.ok(extent(part) <= landmarkBlock.reach, id); assert.ok(part.color === profile.palette.stone || part.color === profile.palette.trim, id); }
  }
});
test('stepWalk with no blockers matches today, and the landmark blocker stops a straight walk', () => {
  const houses = [{ x: 8, z: 0 }, { x: -6, z: 4 }, { x: 0, z: 8 }];
  let seen = { x: 1.2, z: -2 }, plain = { x: 1.2, z: -2 };
  for (let i = 0; i < 48; i++) {
    const yaw = (i % 8) * 0.4, forward = i % 3 === 0 ? -1 : 1, strafe = i % 5 === 0 ? 1 : 0;
    seen = stepWalk(seen.x, seen.z, yaw, forward, strafe, houses); plain = today(plain.x, plain.z, yaw, forward, strafe, houses);
    assert.deepEqual(seen, plain); assert.deepEqual(seen, stepWalk(plain.x, plain.z, 0, 0, 0, houses, 1.35, []));
  }
  for (const [x, z, yaw] of [[0, -2, 0], [0, 2, Math.PI], [2, 0, -Math.PI / 2], [-2, 0, Math.PI / 2]]) {
    let pose = { x, z };
    for (let i = 0; i < 80; i++) { pose = stepWalk(pose.x, pose.z, yaw, 1, 0, [], 1.35, [landmarkBlock]); assert.ok(Math.hypot(pose.x, pose.z) >= landmarkBlock.reach - 1e-9, `${x},${z}`); }
    assert.ok(Math.hypot(pose.x, pose.z) < landmarkBlock.reach + 0.2, `${x},${z} ${pose.x},${pose.z}`);
  }
});
test('spawn and every resident spot for 1 to 12 residents stay outside the blocker', () => {
  assert.ok(Math.hypot(0, -2) > landmarkBlock.reach);
  for (let count = 1; count <= 12; count++) for (const spot of residentSpots(count)) assert.ok(Math.hypot(spot.x - landmarkBlock.x, spot.z - landmarkBlock.z) > landmarkBlock.reach, String(count));
});
test('the pole blocker stops a walk into the banner pole, and spawn and residents stay clear of both blockers', () => {
  assert.deepEqual(poleBlock, { x: 0.95, z: 0, reach: 0.2 });
  const blockers = [landmarkBlock, poleBlock], outside = (pose, block) => Math.hypot(pose.x - block.x, pose.z - block.z) >= block.reach - 1e-9;
  const walk = (x, z, tx, tz) => { let pose = { x, z }, touched = false; const yaw = Math.atan2(tx - x, tz - z); for (let i = 0; i < 80; i++) { pose = stepWalk(pose.x, pose.z, yaw, 1, 0, [], 1.35, blockers); for (const block of blockers) assert.ok(outside(pose, block), `${x},${z} step ${i}`); if (Math.hypot(pose.x - poleBlock.x, pose.z - poleBlock.z) < poleBlock.reach + 0.01) touched = true; } return touched; };
  for (const [x, z] of [[3, 0], [0.95, -2], [0.95, 2], [2, 1.5], [2, -1.5], [-1, -2]]) assert.equal(walk(x, z, poleBlock.x, poleBlock.z), true, `${x},${z} never reached the pole`);
  for (const [x, z] of [[0, -2], [0, 3], [-3, 0], [3, 3]]) walk(x, z, 0, 0);
  for (const block of blockers) {
    assert.ok(Math.hypot(0 - block.x, -2 - block.z) > block.reach);
    for (let count = 1; count <= 12; count++) for (const spot of residentSpots(count)) assert.ok(Math.hypot(spot.x - block.x, spot.z - block.z) > block.reach, String(count));
  }
});
test('the talk prompt names the resident, and the hint backing clears 4.5:1 without break-all', async (t) => {
  const residents = [{ name: 'Mara Vale' }, { name: 'Ada' }];
  assert.equal(walkHint, 'W A S D walk · drag to look · E talk · Esc City');
  assert.equal(walkTalkPrompt(0, residents), 'E · Talk to Mara Vale'); assert.equal(walkTalkPrompt(1, residents), 'E · Talk to Ada'); assert.equal(walkTalkPrompt(-1, residents), walkHint);
  const css = await read('app/neighborhood-walk.css'), scene = await read('app/neighborhood-walk.tsx');
  assert.doesNotMatch(css, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  const rule = css.match(/\.neighborhood-walk-hint\{[^}]+\}/)[0], ink = rule.match(/color:(#[0-9a-fA-F]{6})/)[1], plate = rule.match(/background:(#[0-9a-fA-F]{6})/)[1];
  const [hi, lo] = [lum(ink), lum(plate)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
  assert.ok(ratio >= 4.5, String(ratio)); t.diagnostic(`hint contrast ${ink} on ${plate} = ${ratio.toFixed(2)}`);
  assert.match(scene, /if \(!kits\) \{ const banner = new THREE\.Mesh\(keep\(new THREE\.BoxGeometry\(0\.9, 1\.6, 0\.12\)\)/);
  assert.match(scene, /kits \? \[landmarkBlock, poleBlock\] : undefined/); assert.match(scene, /BoxGeometry\(0\.07, 1\.7, 0\.07\)/); assert.match(scene, /if \(!low\) \{ const cloth = new THREE\.Mesh\(keep\(new THREE\.BoxGeometry\(0\.46, 0\.3, 0\.05\)\)/);
  assert.match(scene, /<p className="neighborhood-walk-hint">\{walkTalkPrompt\(near, residents\)\}<\/p>/); assert.match(scene, /event\.code === 'KeyE'/); assert.doesNotMatch(scene, /aria-live/);
  assert.match(await read('app/city-drive.tsx'), />WASD E</); assert.doesNotMatch(await read('app/city-drive.css'), /neighborhood-walk-hint/);
});
test('the walk renders the hint only with the flag on, and it stays clear of the pill and the card', async (t) => {
  const residents = [{ key: 'h:0', name: 'Ada', nationId: 'kindle', kind: 'human', status: 'idle', you: true }, { key: 'ai:mara', name: 'Mara Vale', nationId: 'kindle', kind: 'ai', status: 'working', you: false }];
  const props = { nationId: 'kindle', cityName: 'Forgehaven', slots: 8, search: '?view=neighborhood&district=6' };
  let chromium; try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  let browser; try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); } catch { return t.skip('headless chromium is not installed'); }
  const [css, concept] = await Promise.all(['app/neighborhood-walk.css', 'app/concept-chrome.css'].map(read));
  const shell = `<!doctype html><html><head><style>*{box-sizing:border-box}html,body{height:100%;margin:0}${css}${concept}</style></head><body><main class="harimu-game game-concept-chrome game-neighborhood-walk game-rail-on" style="position:relative;height:100%;--text-scale:1;--context-height:calc(148px * var(--text-scale));--sidebar-width:30%;--rail-width:calc(78px * var(--text-scale))"><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div><aside class="game-inspector" style="position:absolute;z-index:4;top:var(--hud-height);right:0;bottom:0;width:var(--sidebar-width);overflow:auto"><div id="root"></div></aside></main></body></html>`;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent(shell, { waitUntil: 'load' }); await page.addScriptTag({ content: onBuilt.outputFiles[0].text });
    await page.evaluate(next => window.__mount({ ...next, residents: [], onCity() {} }), props);
    await page.waitForSelector('.neighborhood-walk-hint');
    assert.equal(await page.locator('.neighborhood-walk-hint').evaluate(node => node.textContent), walkHint);
    assert.equal(await page.locator('.neighborhood-walk-hint').getAttribute('aria-live'), null);
    await page.waitForSelector('canvas.neighborhood-walk-canvas');
    assert.equal(await page.locator('canvas.neighborhood-walk-canvas').getAttribute('aria-label'), 'Residential 2, Forgehaven');
    await page.evaluate(next => window.__mount({ ...next, onCity() {} }), { ...props, residents });
    await page.waitForSelector('canvas.neighborhood-walk-canvas');
    await page.evaluate(() => new Promise(resolve => { let n = 0; const step = () => (++n > 8 ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }));
    if (await page.locator('.neighborhood-walk-hint').evaluate(node => node.textContent) !== walkHint) {
      await page.locator('canvas.neighborhood-walk-canvas').focus(); await page.keyboard.down('w');
      await page.waitForFunction(hint => document.querySelector('.neighborhood-walk-hint').textContent === hint, walkHint);
      await page.keyboard.up('w');
    }
    await page.locator('button', { hasText: 'Mara Vale' }).click(); await page.waitForSelector('.neighborhood-walk-card');
    assert.equal(await page.locator('.neighborhood-walk-hint').evaluate(node => node.textContent), walkHint);
    const measure = () => {
      const meets = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      const hint = document.querySelector('.neighborhood-walk-hint'), pill = document.querySelector('.concept-clock-trigger'), card = document.querySelector('.neighborhood-walk-card'), layer = document.querySelector('.neighborhood-walk-layer');
      const hb = hint.getBoundingClientRect(), pb = pill.getBoundingClientRect(), cb = card.getBoundingClientRect(), lb = layer.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(hint);
      const style = getComputedStyle(hint);
      return { hint: { ...{ left: hb.left, top: hb.top, right: hb.right, bottom: hb.bottom, width: hb.width, height: hb.height } }, pill: { left: pb.left, top: pb.top, right: pb.right, bottom: pb.bottom, width: pb.width, height: pb.height }, card: { left: cb.left, top: cb.top, right: cb.right, bottom: cb.bottom, width: cb.width, height: cb.height }, layer: { left: lb.left, top: lb.top, right: lb.right, bottom: lb.bottom }, lines: [...range.getClientRects()].length, overflow: style.overflowWrap, wordBreak: style.wordBreak, fit: hint.scrollWidth <= hint.clientWidth + 1, inside: hb.left >= lb.left - 1 && hb.right <= lb.right + 1 && hb.top >= lb.top - 1 && hb.bottom <= lb.bottom + 1, pillOverlap: meets(hb, pb), cardOverlap: meets(hb, cb) };
    };
    for (const scale of [1, 1.5]) {
      await page.evaluate(value => document.querySelector('main').style.setProperty('--text-scale', String(value)), scale);
      await page.locator('.neighborhood-walk-card').evaluate(node => node.scrollIntoView({ block: 'nearest' }));
      const laid = await page.evaluate(measure);
      t.diagnostic(`${scale * 100}% ${JSON.stringify(laid)}`);
      assert.equal(laid.pillOverlap, false, JSON.stringify(laid)); assert.equal(laid.cardOverlap, false, JSON.stringify(laid));
      assert.equal(laid.inside, true, JSON.stringify(laid)); assert.equal(laid.fit, true, JSON.stringify(laid));
      assert.notEqual(laid.overflow, 'anywhere'); assert.notEqual(laid.wordBreak, 'break-all');
      if (scale === 1.5) assert.ok(laid.lines >= 2, JSON.stringify(laid));
    }
    const off = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await off.setContent('<!doctype html><html><body class="game-neighborhood-walk"><div id="root"></div></body></html>');
    await off.addScriptTag({ content: offBuilt.outputFiles[0].text });
    await off.evaluate(next => window.__mount({ ...next, onCity() {} }), { ...props, residents });
    assert.equal(await off.locator('.neighborhood-walk-hint').count(), 0); assert.equal(await off.locator('.neighborhood-walk-layer').count(), 0);
    assert.equal(await off.evaluate(() => document.getElementById('root').innerHTML), '');
    await page.close(); await off.close();
  } finally { await browser.close(); }
});
