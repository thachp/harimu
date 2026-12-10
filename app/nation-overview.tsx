'use client';
import type { ReactNode } from 'react';
import { Bank, BookOpen, CaretRight, Coins, UsersThree } from '@phosphor-icons/react';
import { NationCrest } from './nation-crest';
import { ExplorePrimaryButton } from './explore-primary';
import { HeaderStatChips } from './panel-v2';
import { nationOverviewFields, type NationOverviewGovernment, type NationOverviewNation } from '@/lib/nation-overview';
import { nationHeaderStats, nationHeaderStatsEnabled } from '@/lib/nation-header-stats';
import { nationActionsEnabled } from '@/lib/nation-actions';
import { nationActionIconsEnabled } from '@/lib/nation-action-icons';
import { nationActionsStackEnabled } from '@/lib/nation-actions-stack';
import { nationActionsNarrowStackEnabled } from '@/lib/nation-actions-narrow-stack';
import { iconSizeSyncEnabled } from '@/lib/icon-size-sync';
import { nationInstitutionRowsEnabled } from '@/lib/nation-institution-rows';
import { nationMottoEnabled } from '@/lib/nation-motto';
import { nationHeaderWordWrapEnabled } from '@/lib/nation-header-word-wrap';
import { nationHeaderChipCapEnabled } from '@/lib/nation-header-chip-cap';
import { nationHeaderIconSizeSyncEnabled } from '@/lib/nation-header-icon-size-sync';
import { nationCities3dEnabled } from '@/lib/nation-cities-3d';
import { economyEnabled } from '@/lib/economy-flag';
import { faithEnabled } from '@/lib/faith-flag';
import { militaryEnabled } from '@/lib/military';
import './nation-overview.css';

const headerIcon = { stability: UsersThree, capital: Bank, currency: Coins } as const;

function NationActions({ explore, onExplore, onInstitutions, actionIcons, actionsStack, actionsNarrowStack, iconSizeSync }: { explore: string | null; onExplore: () => void; onInstitutions?: () => void; actionIcons: boolean; actionsStack: boolean; actionsNarrowStack: boolean; iconSizeSync: boolean }) {
  const synced = actionIcons && iconSizeSync;
  const primary = explore ? <ExplorePrimaryButton label={explore} ariaLabel={`${explore}: open the city`} onClick={onExplore} chevron {...(synced ? { iconSize: '1em' as const, leadingIcon: <Bank size="1em" aria-hidden="true" /> } : actionIcons ? { leadingIcon: <Bank size={18} aria-hidden="true" /> } : {})} /> : null;
  const secondary = onInstitutions ? <button type="button" className="nation-overview-secondary" onClick={onInstitutions}>{synced ? <BookOpen size="1em" aria-hidden="true" /> : actionIcons ? <BookOpen size={18} aria-hidden="true" /> : null}View institutions</button> : null;
  if (!primary && !secondary) return null;
  const row = ['nation-overview-actions'];
  if (actionIcons) row.push('nation-overview-action-icons');
  if (synced) row.push('nation-overview-icon-size-sync');
  if (actionsStack) row.push('nation-overview-actions-stack');
  if (actionsStack && actionsNarrowStack) row.push('nation-overview-actions-narrow-stack');
  return <div className={row.join(' ')}>{primary}{secondary}</div>;
}

function InstitutionList({ items, onCivic, rows, iconSizeSync }: { items: readonly { id: string; name: string }[]; onCivic: () => void; rows: boolean; iconSizeSync: boolean }) {
  if (!rows) return <ul className="nation-overview-institutions" aria-label="Institutions">{items.map(item => <li key={item.id}><button type="button" onClick={onCivic}>{item.name}</button></li>)}</ul>;
  const list = ['nation-overview-institutions', 'nation-overview-institution-rows', iconSizeSync ? 'nation-overview-institution-rows-sync' : ''].filter(Boolean).join(' ');
  return <ul className={list} aria-label="Institutions">{items.map(item => <li key={item.id}><button type="button" className="nation-overview-institution-row" onClick={onCivic}><span className="nation-overview-institution-name">{item.name}</span><CaretRight size={iconSizeSync ? '1em' : 18} aria-hidden="true" /></button></li>)}</ul>;
}

/** #1166: the nation-view side panel. Every value comes from the nation record or that nation's government read.
 *  #392 UI 41: with NEXT_PUBLIC_HARIMU_NATION_HEADER_STATS, Stability, Capital and Currency move into header chips and the old trio is not repeated. Flag off keeps this panel as it is.
 *  #392 UI 42: with NEXT_PUBLIC_HARIMU_NATION_ACTIONS, Explore {capital} is the shared gold primary with a trailing chevron.
 *  View institutions is rendered only when the caller passes the institutions destination. Flag off keeps the outlined Explore button.
 *  #392 UI 45: with NEXT_PUBLIC_HARIMU_NATION_MOTTO, the nation motto sits to the right of the title. A blank motto stays hidden. Flag off keeps it under the name.
 *  #392 UI 53: with NEXT_PUBLIC_HARIMU_NATION_ACTION_ICONS, and only while that action row is on, Explore {capital} leads with a bank mark and keeps the chevron. View institutions leads with a book. A missing flag leaves the row as it is.
 *  #392 UI 54: with NEXT_PUBLIC_HARIMU_NATION_ACTIONS_STACK, and only while that action row is on, the two buttons size from their words and wrap onto a full-width row before a word is clipped. A missing flag leaves the row as it is.
 *  #392 UI 55: with NEXT_PUBLIC_HARIMU_NATION_ACTIONS_NARROW_STACK, and only while the UI 54 stack flag is also on, the two actions each take a full row at 390px. A missing flag leaves the row as it is.
 *  #392 UI 56: with NEXT_PUBLIC_HARIMU_ICON_SIZE_SYNC, and only while the action icons are on, those marks use size 1em. Flag off keeps size 18.
 *  #392 UI 57: with NEXT_PUBLIC_HARIMU_NATION_INSTITUTION_ROWS, each government role is a full-width row with a trailing caret. Flag off keeps the plain buttons.
 *  #392 UI 58: with NEXT_PUBLIC_HARIMU_NATION_HEADER_WORD_WRAP, and only while the motto or the header chips are also on, those strings wrap on word boundaries. A missing flag leaves the header as it is.
 *  #392 UI 59: with NEXT_PUBLIC_HARIMU_NATION_HEADER_CHIP_CAP, and only while the word-wrap flag is also on and header chips are shown, each chip minimum width is min(100%, min-content). A missing flag leaves those chips as they are.
 *  #392 UI 63: with NEXT_PUBLIC_HARIMU_NATION_HEADER_ICON_SIZE_SYNC, and only while header chips are shown, those marks use size 1em. Flag off keeps size 16. */
export function NationOverview({ nation, government = null, onExplore, onCivic, onInstitutions, onMilitary, onEconomy, onFaith, actionIcons = nationActionIconsEnabled(), actionsStack = nationActionsStackEnabled(), actionsNarrowStack = nationActionsNarrowStackEnabled(), iconSizeSync = iconSizeSyncEnabled(), institutionRows = nationInstitutionRowsEnabled(), headerWordWrap = nationHeaderWordWrapEnabled(), headerChipCap = nationHeaderChipCapEnabled(), headerIconSizeSync = nationHeaderIconSizeSyncEnabled(), visit = null }: {
  nation: NationOverviewNation;
  government?: NationOverviewGovernment;
  onExplore: () => void;
  onCivic: () => void;
  onInstitutions?: () => void;
  onMilitary?: () => void;
  onEconomy?: () => void;
  onFaith?: () => void;
  actionIcons?: boolean;
  actionsStack?: boolean;
  actionsNarrowStack?: boolean;
  iconSizeSync?: boolean;
  institutionRows?: boolean;
  headerWordWrap?: boolean;
  headerChipCap?: boolean;
  headerIconSizeSync?: boolean;
  visit?: ReactNode;
}) {
  const fields = nationOverviewFields(nation, government);
  const headerOn = nationHeaderStatsEnabled();
  const actionsOn = nationActionsEnabled();
  const mottoAside = nationMottoEnabled() ? fields.motto : null;
  const chips = headerOn ? nationHeaderStats(fields).map(stat => { const Icon = headerIcon[stat.id]; return { ...stat, icon: <Icon size={headerIconSizeSync ? '1em' : 16} /> }; }) : [];
  const headerWordWrapOn = headerWordWrap && (Boolean(mottoAside) || chips.length > 0);
  const headerChipCapOn = headerChipCap && headerWordWrapOn && chips.length > 0;
  const headerIconSizeSyncOn = headerIconSizeSync && chips.length > 0;
  const stats = [
    fields.stability !== null ? ['Stability', `${fields.stability} / 100`] as const : null,
    fields.capital ? ['Capital', fields.capital] as const : null,
    fields.currency ? ['Currency', fields.currency] as const : null,
  ].filter(row => row !== null);
  const rows = [
    fields.government ? ['Government', fields.government] as const : null,
    fields.economy ? ['Economy', fields.economy] as const : null,
    fields.faith ? ['Faith', fields.faith] as const : null,
  ].filter(row => row !== null);
  return <section className="nation-overview" aria-label={fields.name ? `${fields.name} overview` : 'Nation overview'}>
    <header className={['nation-overview-head', chips.length > 0 ? 'nation-overview-head-chips' : '', mottoAside ? 'nation-overview-head-tagline' : '', headerWordWrapOn ? 'nation-overview-header-word-wrap' : '', headerChipCapOn ? 'nation-overview-header-chip-cap' : '', headerIconSizeSyncOn ? 'nation-overview-header-icon-size-sync' : ''].filter(Boolean).join(' ')}>
      <NationCrest id={nation.id} size={56} force labelled />
      <div>
        {fields.name && <h2>{fields.name}</h2>}
        <p className="nation-overview-kicker">Nation overview</p>
        {!mottoAside && fields.motto && <p className="nation-overview-motto">{fields.motto}</p>}
      </div>
      {mottoAside && <p className="nation-overview-tagline">{mottoAside}</p>}
      <HeaderStatChips stats={chips} />
    </header>
    {!headerOn && stats.length > 0 && <dl className="nation-overview-stats">{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {rows.length > 0 && <dl className="nation-overview-rows">{rows.map(([label, value]) => label === 'Faith' && faithEnabled() && onFaith ? <div key={label} className="faith-v2"><button type="button" onClick={onFaith}><dt>{label}</dt><dd>{value}</dd><CaretRight size={18} aria-hidden="true" /></button></div> : <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {fields.institutions.length > 0 && <InstitutionList items={fields.institutions} onCivic={onCivic} rows={institutionRows} iconSizeSync={iconSizeSync} />}
    {militaryEnabled() && onMilitary ? <ul className="nation-overview-institutions nation-overview-institution-rows" aria-label="Military"><li><button type="button" className="nation-overview-institution-row" onClick={onMilitary}><span className="nation-overview-institution-name">Military</span><CaretRight size={18} aria-hidden="true" /></button></li></ul> : null}
    {economyEnabled() && onEconomy ? <ul className="nation-overview-institutions nation-overview-institution-rows" aria-label="Economy"><li><button type="button" className="nation-overview-institution-row" onClick={onEconomy}><span className="nation-overview-institution-name">Economy</span><CaretRight size={18} aria-hidden="true" /></button></li></ul> : null}
    {actionsOn ? <NationActions explore={fields.explore} onExplore={onExplore} onInstitutions={onInstitutions} actionIcons={actionIcons} actionsStack={actionsStack} actionsNarrowStack={actionsNarrowStack} iconSizeSync={iconSizeSync} /> : fields.explore && <button type="button" className="nation-overview-primary" aria-label={`${fields.explore}: open the city`} onClick={onExplore}>{fields.explore}</button>}
    {nationCities3dEnabled() && visit ? <div className="nation-overview-visit"><h3>Visit</h3>{visit}</div> : null}
  </section>;
}
