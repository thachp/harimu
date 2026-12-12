'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssemblySnapshot } from '../lib/assembly';
import { ballotExplainer, resultsCaption } from '../lib/assembly-copy';
import { resultsCaption as turnoutCaption } from '../lib/kindle-certification-copy';
import { NationDocument } from './nation-document';
import { AiBadge } from './ai-disclosure';
import { ActionButton } from './action-button';
import { SessionRetry, useLoadRetry } from './session-retry';
import { GameTimer } from './game-timer';
import { KindleCivicChoice, KindleCivicField, KindleCivicReview, kindleCivicBallotEnabled } from './kindle-civic-ballot';

type Snapshot = AssemblySnapshot & { eligibility?: { eligible: boolean; reason: string }; error?: string; nextOpen?: { at: number; line: string; proposal: true } }; // #1644: nextOpen only with HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED, while waiting or closed

/** #283: the Kindle mid-term Assembly ballot and published count. Presentational: the wrapper below owns fetching. */
export function AssemblyPanel({ snapshot, selected, onSelect, onVote, reason, error }: { snapshot: Snapshot; selected: string; onSelect: (partyId: string) => void; onVote: () => void; reason: string | null; error?: string }) {
  const name = (id: string) => snapshot.parties.find(p => p.id === id)?.name ?? id;
  const result = snapshot.result;
  return <NationDocument nationId="kindle" className="ranked-ballot assembly-ballot" label="Kindle mid-term Assembly">
    <h3>{ballotExplainer.title}</h3>
    {ballotExplainer.lines.map(line => <p key={line.text}>{line.text}</p>)}
    <p>{ballotExplainer.aiNote.text}</p>
    <ul className="ballot-candidates">{snapshot.parties.map(party => <li key={party.id}><h4>{party.name} <AiBadge /></h4><p>{party.ideology}</p></li>)}</ul>
    <p>Your district: {snapshot.yourDistrict.name}. {snapshot.seats.up} of {snapshot.seats.perDistrict} seats in each district are up.</p>
    {snapshot.status === 'waiting' && <p>Voting has not opened yet.</p>}
    {snapshot.status === 'open' && snapshot.closesAt !== null && <GameTimer endsAt={snapshot.closesAt * 1000} label="Voting closes" />}
    {snapshot.nextOpen && <p role="status" aria-label="Next mid-term Assembly election">{snapshot.nextOpen.line}</p>}
    {snapshot.voted && <p className="i-voted" role="status">I Voted · your receipt is recorded.</p>}
    {snapshot.status === 'open' && !snapshot.voted && (kindleCivicBallotEnabled() ? <form className="kindle-civic-ballot" onSubmit={event => { event.preventDefault(); if (!reason && selected) onVote(); }}>
      <KindleCivicField n={1} legend="Pick one party list">
        {snapshot.parties.map(party => <KindleCivicChoice key={party.id} name="assembly-party" value={party.id} checked={selected === party.id} onChange={() => onSelect(party.id)}>{party.name}</KindleCivicChoice>)}
      </KindleCivicField>
      <KindleCivicReview n={2} summary={selected ? name(selected) : 'Pick one party list.'}>
        <ActionButton type="submit" reason={reason ?? (selected ? null : 'Pick one party list.')}>Cast ballot</ActionButton>
      </KindleCivicReview>
    </form> : <form onSubmit={event => { event.preventDefault(); if (!reason && selected) onVote(); }}>
      <fieldset><legend>Pick one party list</legend>
        {snapshot.parties.map(party => <label key={party.id}><input type="radio" name="assembly-party" value={party.id} checked={selected === party.id} onChange={() => onSelect(party.id)} /> {party.name}</label>)}
      </fieldset>
      <ActionButton type="submit" reason={reason ?? (selected ? null : 'Pick one party list.')}>Cast ballot</ActionButton>
    </form>)}
    {error && <p role="alert">{error}</p>}
    {snapshot.status === 'closed' && result && <section aria-label="Published Assembly count">
      <p>{resultsCaption.humanVotesOnly.text} {resultsCaption.districtCounts.text}</p>
      {result.turnout ? <p>{turnoutCaption.turnout.replace('{turnout}', result.turnout)}</p> : null}
      {result.districts.map(d => <div key={d.districtId}><h4>{d.name}</h4>
        <table><thead><tr><th>Party list</th><th>Human votes</th><th>Seats won</th><th>Seats now</th></tr></thead>
          <tbody>{snapshot.parties.map(p => <tr key={p.id}><td>{name(p.id)}</td><td>{d.human[p.id]}</td><td>{d.seatsWon[p.id]}</td><td>{d.seatsAfter[p.id]}</td></tr>)}</tbody></table>
        {!d.contested && <p>{d.belowMinimum ? 'Too few ballots were cast here to count, so they are published but the seats up stay as they were.' : 'No ballots were cast here, so the seats up stay as they were.'}</p>}
      </div>)}
      <h4>Kindle Press</h4>
      <ul>{snapshot.headlines.map(h => <li key={`${h.districtId}:${h.partyId}`}><strong>{h.headline}</strong> {h.body}</li>)}</ul>
    </section>}
    {snapshot.status === 'closed' && !result && <p>The count is not available yet.</p>}
  </NationDocument>;
}

/** Renders nothing while the flag is off (GET /api/assembly answers 404). #1683: onSnapshot reports a successful read, including a vote, the same way RankedBallot reports the presidential ballot. */
export function AssemblyBallot({ onSnapshot }: { onSnapshot?: (snapshot: AssemblySnapshot) => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null), [selected, setSelected] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const callback = useRef(onSnapshot);
  useEffect(() => { callback.current = onSnapshot; }, [onSnapshot]);
  const load = useLoadRetry(), { fail: loadFail, attempt: loadAttempt } = load;
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try { const response = await fetch('/api/assembly', { cache: 'no-store', signal }); if (!response.ok) { if (response.status >= 500) loadFail(); setSnapshot(null); return; } const data = await response.json() as Snapshot; setSnapshot(data); callback.current?.(data); } catch { if (!signal?.aborted) loadFail(); /* the panel simply stays as it was; #928: Retry when there is nothing to show */ }
  }, [loadFail]);
  useEffect(() => { const controller = new AbortController(); const timer = setTimeout(() => void refresh(controller.signal), 0); return () => { clearTimeout(timer); controller.abort(); }; }, [refresh, loadAttempt]);
  if (!snapshot) return load.failed ? <SessionRetry name={'Kindle mid-term Assembly'} onRetry={load.retry} /> : null;
  const reason = busy ? 'Saving your ballot.' : !snapshot.privacyReady ? snapshot.privacyReason : snapshot.eligibility && !snapshot.eligibility.eligible ? snapshot.eligibility.reason : null;
  const vote = async () => {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/assembly', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'vote', electionId: snapshot.id, requestId: crypto.randomUUID(), partyId: selected }) });
      const data = await response.json() as Snapshot;
      if (!response.ok) throw new Error(data.error ?? 'Ballot could not be confirmed.');
      setSnapshot(data); callback.current?.(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Connection interrupted. Refresh to check your ballot status.'); } finally { setBusy(false); }
  };
  return <AssemblyPanel snapshot={snapshot} selected={selected} onSelect={setSelected} onVote={() => void vote()} reason={reason} error={error} />;
}
