// #741: the Kindle civic rank (docs §11.6): an honor, never an office. Shown only when GET /api/citizen sends civicRank (Kindle, HARIMU_CIVIC_RANK_ENABLED on).
'use client';
import { useState } from 'react';
import type { CivicRank } from '@/lib/civic-rank-rules';

const spk = (minor: number) => `${(minor / 100).toFixed(0)} SPK`;
/** #1600: optional "Share my rank in city chat". `rankBrag` is the server-composed line (absent unless all three flags are on and the rank is above Resident); the card shows it as-is and sends no text. */
function ShareRank({ line }: { line: string }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy' | 'done'>('idle'), [error, setError] = useState('');
  const share = async () => {
    setStep('busy'); setError('');
    try {
      const response = await fetch('/api/citizen/civic-rank', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'share-rank', id: crypto.randomUUID() }) });
      const data = await response.json() as { error?: string };
      if (response.ok) setStep('done'); else { setError(data.error ?? 'Could not share your rank.'); setStep('confirm'); }
    } catch { setError('Could not share your rank.'); setStep('confirm'); }
  };
  if (step === 'done') return <p className="civic-rank-note" role="status">Shared in your city chat.</p>;
  if (step === 'idle') return <button type="button" onClick={() => setStep('confirm')}>Share my rank in city chat</button>;
  return <div className="civic-rank-share" role="group" aria-label="Share my rank">
    <p>This will post to your city chat under your chat name:</p><blockquote>{line}</blockquote>
    <button type="button" disabled={step === 'busy'} onClick={() => void share()}>Post it</button> <button type="button" disabled={step === 'busy'} onClick={() => setStep('idle')}>Cancel</button>
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}
export function CivicRankCard({ civicRank, rankBrag }: { civicRank?: CivicRank | null; rankBrag?: string | null }) {
  if (!civicRank) return null;
  const { have, needs } = civicRank.progress;
  const rows = needs ? ([['Settled shifts', have.shifts, needs.shifts, String], ['Civic acts (signatures, ballots)', have.civicActs, needs.civicActs, String], ['Wallet', have.walletMinor, needs.walletMinor, spk]] as const)
    .filter(([, , need]) => need > 0) : [];
  return <section className="civic-rank-card" aria-label="Civic rank">
    <h3>Civic rank: {civicRank.rank}</h3>
    {civicRank.next ? <><p>Toward {civicRank.next}:</p>
      <ul>{rows.map(([label, value, need, fmt]) => <li key={label} data-met={value >= need ? 'true' : undefined}>{label}: {fmt(Math.min(value, need))} of {fmt(need)}</li>)}</ul></>
      : <p>The highest civic rank in Kindle.</p>}
    <p className="civic-rank-note">An honor of the Republic. It grants no office or vote weight.</p>
    {rankBrag ? <ShareRank line={rankBrag} /> : null}
  </section>;
}
