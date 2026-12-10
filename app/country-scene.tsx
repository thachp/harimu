'use client';
import { useEffect, useState } from 'react';
import { citiesForNation, cityForNation } from '../lib/cities';
import { desktopGateEnabled } from '../lib/desktop-gate';
import { clearNationCity, nationCities3dEnabled, onNationCity, pickNationCity } from '../lib/nation-cities-3d';
import { NationCitiesScene } from './nation-cities-scene';
import styles from './country-scene.module.css';

import { countryWord } from '../lib/ui-v2-rail';
/** #1445 slice 12. Same visit lines in the stage (flag off) and the Nation panel (flag on). */
export function NationMapCopy({ preview, currentName, homeName, lead = false, notes = false }: { preview: boolean; currentName?: string | null; homeName?: string | null; lead?: boolean; notes?: boolean }) {
  return <>
    {lead && <p>{preview ? 'Sample visit · no citizen changes. ' : ''}Free, instant travel within this nation · home city unchanged.</p>}
    {lead && <p>Current city: <strong>{currentName ?? 'Not visiting'}</strong> · Home city: <strong>{homeName ?? 'None in this nation'}</strong></p>}
    {notes && preview ? <small>Presence shows in your own nation</small> : null}
    {notes && <small>Static lore and illustrative geography · jobs and markets are shared. Presence is opt-in (90-second expiry, refreshed every 15 seconds, may include you).</small>}
  </>;
}
export function CountryScene({ nationId, currentCityId, homeCityId, onTravel, pending = false, presence, travelEnabled = true, preview = false, bleed = false }: {
  nationId: string; currentCityId: string | null; homeCityId: string | null;
  onTravel: (cityId: string) => void; pending?: boolean;
  travelEnabled?: boolean; preview?: boolean; bleed?: boolean;
  presence?: readonly { cityId: string; present: number }[];
}) {
  const [destinationId, setDestinationId] = useState<string | null>(null);
  useEffect(() => clearNationCity, [nationId]);
  useEffect(() => onNationCity(id => { if (!pending) setDestinationId(id); }), [pending]);
  const cities = citiesForNation(nationId);
  const destination = destinationId ? cityForNation(nationId, destinationId) : undefined;
  const current = currentCityId ? cityForNation(nationId, currentCityId) : undefined;
  const home = homeCityId ? cityForNation(nationId, homeCityId) : undefined;
  const pins = [{x:50,y:32},{x:26,y:76},{x:76,y:76}];
  const fill = nationCities3dEnabled() && bleed;
  const copy = { preview, currentName: current?.name, homeName: home?.name };
  return <section className={bleed ? `${styles.country} ${styles.bleed} nation-map-bleed${fill ? ' nation-stage-fill' : ''}` : styles.country} aria-labelledby="country-scene-title">
    <h2 id="country-scene-title">{countryWord()} map</h2>
    {fill ? null : NationMapCopy({ ...copy, lead: true })}
    <div className={`${styles.map} nation-cities-map`} aria-label="Illustrative country map">
      {nationCities3dEnabled() && desktopGateEnabled() ? <NationCitiesScene nationId={nationId} cities={cities} selectedId={destination?.id ?? null} onSelect={id => { if (!pending) pickNationCity(id); }} /> : null}
      <svg viewBox="0 0 100 100" aria-hidden="true"><path d="M14 20 38 9 62 15 88 30 83 58 92 77 68 90 45 82 23 89 9 62 18 42Z"/><path className={styles.routes} d="M26 64 50 40 76 64"/></svg>
      {cities.map((city, index) => {
        const count = presence?.find(entry => entry.cityId === city.id)?.present;
        const knownCount = Number.isInteger(count) && count! >= 0;
        const presenceLine = knownCount ? `${count} sharing presence` : preview ? null : 'Online count unavailable';
        const status = [city.capital ? 'Capital' : '', city.id === currentCityId ? 'Current' : '', city.id === homeCityId ? 'Home' : ''].filter(Boolean).join(' · ');
        return <button type="button" key={city.id} className={styles.pin} data-capital={bleed && city.capital ? 'true' : undefined}
        style={{left:`clamp(calc(var(--pin-max) / 2), ${pins[index].x}%, calc(100% - var(--pin-max) / 2))`,top:`clamp(var(--pin-edge, 0px), ${pins[index].y}%, calc(100% - var(--pin-edge, 0px)))`}} aria-pressed={destination?.id === city.id}
        aria-label={[city.name, status, presenceLine].filter(Boolean).join(', ')}
        onClick={() => { if (!pending) pickNationCity(city.id); }} disabled={pending} aria-describedby={pending ? "city-travel-pending-reason" : undefined}>
        {bleed && city.capital ? <span className={styles.capitalMarker} aria-hidden="true" /> : null}<span>{city.name}</span><small>{status}</small>
        {presenceLine ? <small>{presenceLine}</small> : null}
      </button>; })}
    </div>
    {pending && <p id="city-travel-pending-reason" role="status">Your travel is being confirmed. Please wait before changing the destination.</p>}
    {fill ? null : NationMapCopy({ ...copy, notes: true })}
    {destination && <section className={styles.destination} aria-label="Travel destination" aria-live="polite">
      <h3>{destination.name}</h3><p>{destination.description}</p>
      {destination.id === currentCityId ? <p>You are already in this city.</p> : <><p>Travel confirmation: 0 cost · instant arrival · home city unchanged.</p>
        <button type="button" disabled={pending || !travelEnabled} aria-describedby={pending ? "city-travel-pending-reason" : !travelEnabled ? "city-travel-access-reason" : undefined} onClick={() => { if (!pending && travelEnabled) onTravel(destination.id); }}>{pending ? 'Travelling…' : `Travel to ${destination.name}`}</button></>}
      <button type="button" disabled={pending} aria-describedby={pending ? "city-travel-pending-reason" : undefined} onClick={() => { if (!pending) setDestinationId(null); }}>Cancel</button>
    </section>}
    {!travelEnabled && <p id="city-travel-access-reason">Travel requires your citizen’s own nation and a loaded city account.</p>}
    {!cities.length && <p>City travel is unavailable for this nation.</p>}
  </section>;
}
