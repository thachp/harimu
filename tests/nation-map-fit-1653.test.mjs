/** #1653. At 1280×800 with the citizen dock and a destination open, the stage does not scroll at 100% text. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/** @param {string} file */
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('the nation stage fits at 1280×800 with the dock and a destination open', async (t) => {
  const countryCss = await read('app/country-scene.module.css');
  const slice = countryCss.slice(countryCss.indexOf('#1445 slice 7'));
  const desktop = slice.slice(slice.indexOf('@media(min-width:761px)'), slice.indexOf('\n}') + 2);
  assert.match(slice, /min-height:calc\(120px \* var\(--text-scale, 1\)\)/);
  assert.match(slice, /--pin-edge:min\(calc\(56px \* var\(--text-scale, 1\)\), 15%\)/);
  assert.match(desktop, /:has\(:global\(\.citizen-dock\)\) \.destination\{margin-top:4px;padding:4px\}/);
  assert.doesNotMatch(desktop, /:has\(div\)/);
  assert.match(desktop, /\+:global\(\.world-zones-open\)\{min-height:min-content;padding-bottom:var\(--nation-clock-clear\)\}/);
  assert.match(await read('app/world-zones.tsx'), /className=\{show \? `\$\{styles\.zones\} world-zones-open` : styles\.zones\}/);
  assert.match(countryCss, /\.destination button \{ min-height: 44px; margin: 4px; \}/);
  assert.doesNotMatch(countryCss, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { return t.skip('playwright is not installed'); }
  let browser;
  try { browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] }); }
  catch { return t.skip('headless chromium is not installed'); }
  /** @param {string} css */
  const unwrap = css => css.replace(/:global\(([^)]+)\)/g, '$1');
  const [shell, concept, zoom, cities, zones] = await Promise.all(
    ['app/game-shell.css', 'app/concept-chrome.css', 'app/zoom-path.css', 'app/nation-cities.css', 'app/world-zones.module.css'].map(read),
  );
  const style = `*{box-sizing:border-box}html,body{height:100%;margin:0}body{font-family:Inter,ui-sans-serif,system-ui,sans-serif}${shell}${concept}${zoom}${cities}${unwrap(countryCss)}${zones}`;
  const destination = `<section class="destination" aria-label="Travel destination"><h3>Tarrek Foundry</h3><p>An industrial city of brick foundries near the eastern lava fields.</p><p>Travel confirmation: 0 cost · instant arrival · home city unchanged.</p><button type="button">Travel to Tarrek Foundry</button><button type="button">Cancel</button></section>`;
  const footnote = `<small>Reduced-scale preview map · read-only. Buying, founding cities and war are not available yet.</small>`;
  const grid = `<div class="grid" style="grid-template-columns:repeat(8,1fr)">${'<button type="button" class="square" style="background:#c9893a"></button>'.repeat(48)}</div><section class="inspector" aria-label="Square inspector"><h3>Square 12, 6 · capital</h3><dl><div><dt>Acquisition</dt><dd>Purchasable when unclaimed; transferable by treaty; capturable in war</dd></div></dl><button type="button">Close</button></section>`;
  const pageHtml = (scale, body) => `<!doctype html><html style="--text-scale:${scale}"><head><style>${style}</style></head><body><main class="harimu-game game-mode-city has-inspector game-rail-on game-zoom-on game-zoom-country game-concept-chrome game-place-nav" style="--text-scale:${scale}"><div class="game-stage game-country-stage"><div class="game-country-header"><nav class="game-zoom-path" aria-label="Zoom path"><a href="?view=world">World</a><span class="game-zoom-path-sep">&gt;</span><span aria-current="page">Kindle Republic</span></nav></div><section class="country bleed nation-map-bleed"><h2>Nation map</h2><p>Sample visit · no citizen changes. Free, instant travel within this nation · home city unchanged.</p><p>Current city: <strong>Forgehaven</strong> · Home city: <strong>Forgehaven</strong></p><div class="map nation-cities-map"><svg viewBox="0 0 100 100"></svg></div><small class="presence">Presence shows in your own nation</small><small class="lore">Static lore and illustrative geography · jobs and markets are shared. Presence is opt-in (90-second expiry, refreshed every 15 seconds, may include you).</small>${destination}</section><section class="${body ? 'zones world-zones-open' : 'zones'}" aria-label="World map zones"><label id="zone-overlay-toggle" class="toggle"><input id="zone-overlay" type="checkbox" checked /> Zone overlay</label>${body}${footnote}</section></div><div class="concept-clock"><button type="button" class="concept-clock-trigger">World preview</button></div><nav class="citizen-dock" aria-label="Citizen communications"><button type="button">Chat</button><button type="button">News</button><button type="button">Civic inbox</button></nav></main></body></html>`;
  /** @param {import('playwright').Page} page */
  const readLayout = page => page.evaluate(() => {
    const stage = document.querySelector('.game-country-stage');
    const note = document.querySelector('.zones > small');
    const badge = document.querySelector('.concept-clock-trigger');
    const label = document.getElementById('zone-overlay-toggle');
    const nb = note.getBoundingClientRect(), bb = badge.getBoundingClientRect(), lb = label.getBoundingClientRect();
    const target = document.elementFromPoint(lb.left + lb.width / 2, lb.top + lb.height / 2);
    const id = target && target.id ? target.id : '';
    const tag = target ? target.tagName : '';
    const button = document.querySelector('.destination button');
    const zonesSection = document.querySelector('.zones');
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;padding-bottom:var(--nation-clock-clear)';
    zonesSection.appendChild(probe);
    const clockPad = getComputedStyle(probe).paddingBottom;
    probe.remove();
    return {
      scroll: stage.scrollHeight - stage.clientHeight,
      mapMin: getComputedStyle(document.querySelector('.map')).minHeight,
      buttonMin: Number.parseFloat(getComputedStyle(button).minHeight),
      intersects: !(nb.right <= bb.left || bb.right <= nb.left || nb.bottom <= bb.top || bb.bottom <= nb.top),
      gap: bb.top - nb.bottom,
      onToggle: id === 'zone-overlay-toggle' || id === 'zone-overlay' || (target && label.contains(target)),
      tag,
      zonesOpen: zonesSection.classList.contains('world-zones-open'),
      zonesPad: getComputedStyle(zonesSection).paddingBottom,
      clockPad,
    };
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent(pageHtml(1, ''), { waitUntil: 'load' });
    const fit = await readLayout(page);
    assert.ok(fit.scroll <= 0, JSON.stringify(fit));
    assert.equal(fit.intersects, false, JSON.stringify(fit));
    assert.equal(fit.onToggle, true, JSON.stringify(fit));
    assert.equal(fit.tag === 'LABEL' || fit.tag === 'INPUT', true, fit.tag);
    assert.equal(fit.mapMin, '120px');
    assert.equal(fit.buttonMin, 44);
    assert.equal(fit.zonesOpen, false);
    assert.notEqual(fit.zonesPad, fit.clockPad, JSON.stringify({ zonesPad: fit.zonesPad, clockPad: fit.clockPad }));
    t.diagnostic(`fit scroll ${fit.scroll} zonesOpen ${fit.zonesOpen} pad ${fit.zonesPad} clock ${fit.clockPad}`);
    for (const scale of [1, 1.5]) {
      await page.setContent(pageHtml(scale, grid), { waitUntil: 'load' });
      await page.evaluate(() => { document.querySelector('.game-country-stage').scrollTop = document.querySelector('.game-country-stage').scrollHeight; });
      const cleared = await readLayout(page);
      assert.equal(cleared.intersects, false, JSON.stringify({ scale, cleared }));
      assert.ok(cleared.gap >= 8, JSON.stringify({ scale, gap: cleared.gap }));
      assert.equal(cleared.zonesOpen, true);
      assert.equal(cleared.zonesPad, cleared.clockPad);
      t.diagnostic(`scale ${scale} scroll ${cleared.scroll} gap ${cleared.gap}`);
    }
    await page.close();
  } finally { await browser.close(); }
});
