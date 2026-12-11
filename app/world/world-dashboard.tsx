'use client';
import { useEffect, useState } from 'react';
import type { WorldSnapshot } from '@/lib/world-snapshot';
import { downloadCommand, worldDashboardRefreshMs } from '@/lib/world-dashboard';

const dash = '—';
const time = (seconds: number | null) => seconds == null ? dash : new Date(seconds * 1000).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }) + ' PT';

/** #1728: reads only GET /api/world/snapshot, about every 60 s (text swaps in place, focus never moves). No sign-in, form or play entry. */
export function WorldDashboard({ initial = null }: { initial?: WorldSnapshot | null }) {
  const [snap, setSnap] = useState<WorldSnapshot | null>(initial), [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => fetch('/api/world/snapshot').then(r => (r.ok ? r.json() : null) as Promise<WorldSnapshot | null>).then(data => { if (live && data) setSnap(data); }).catch(() => {});
    load(); const timer = setInterval(load, worldDashboardRefreshMs);
    return () => { live = false; clearInterval(timer); };
  }, []);
  const names = Object.fromEntries((snap?.nations ?? []).map(n => [n.id, n.name])), colors = Object.fromEntries((snap?.nations ?? []).map(n => [n.id, n.color]));
  const copy = () => navigator.clipboard?.writeText(downloadCommand).then(() => setCopied(true), () => setCopied(false));
  return <div className="world-dash">
    <a className="world-dash-skip" href="#world-main">Skip to content</a>
    <header className="world-dash-head"><strong>HARIMU</strong><a href="#download">Download</a></header>
    <main id="world-main">
      <h1>The world of Harimu, live</h1>
      <p className="world-dash-muted">{snap ? `As of ${time(snap.asOf)} · Day ${snap.gameDay}` : 'Loading the world…'}</p>
      <section id="download" className="world-dash-panel"><h2>Download Harimu</h2>
        <p><code>{downloadCommand}</code> <button type="button" onClick={copy}>Copy</button> <span role="status">{copied ? 'Copied' : ''}</span></p>
        <p className="world-dash-muted">Installers coming later</p></section>
      <section className="world-dash-panel"><h2>World map</h2>
        {snap && <div className="world-dash-map" role="img" aria-label={`World map, ${snap.map.width} by ${snap.map.height} squares`} style={{ gridTemplateColumns: `repeat(${snap.map.width}, 1fr)` }}>
          {snap.map.owners.map((owner, i) => <span key={i} data-capital={snap.map.capitals.includes(i) || undefined} style={owner ? { background: colors[owner] } : undefined} />)}</div>}</section>
      <section className="world-dash-panel"><h2>Wars and treaties</h2><ul>
        {snap?.wars.map(w => <li key={`${w.attacker}-${w.defender}`}>War: {names[w.attacker] ?? w.attacker} against {names[w.defender] ?? w.defender} ({w.status})</li>)}
        {snap?.treaties.map(t => <li key={`${t.kind}-${t.nations.join('-')}`}>{t.kind === 'trade' ? 'Trade' : 'Non-aggression'}: {t.nations.map(id => names[id] ?? id).join(' and ')}, until {time(t.endsAt)}</li>)}
        {snap && !snap.wars.length && <li>No wars</li>}</ul></section>
      <section className="world-dash-panel"><h2>Nations</h2><ul className="world-dash-nations">
        {snap?.nations.map(n => <li key={n.id} style={{ borderColor: n.color }}><strong>{n.name}</strong><span>{n.capital}</span>
          <span>{n.leader ? `${n.leader.title} ${n.leader.name}` : 'Coming soon'}</span>
          <span>Stability: {'fogged' in n ? 'Fogged' : n.stability ?? dash}</span><span>Population: {n.populationBand ?? dash}</span></li>)}</ul></section>
      <section className="world-dash-panel"><h2>Markets</h2><p>Price index: {snap?.priceIndex ?? dash}</p></section>
      <section className="world-dash-panel"><h2>News and gazettes</h2><ul>
        {snap?.news.map(e => <li key={`${e.occurredAt}-${e.headline}`}><strong>{e.headline}</strong> {e.detail}</li>)}</ul></section>
    </main>
  </div>;
}
