/** #1591: the "Need support?" panel (docs Wellbeing "Mental health resources": easy access to support resources from anywhere; open question 10:
 *  retain access to support resources). Client-only and static: nothing is stored, sent, logged, counted or detected, and the AI distress lines stay
 *  unwired. The wording is the #538 copy module as is; the one resource link is Architect-approved on #1591 (a worldwide directory that picks the region).
 *  NEXT_PUBLIC_HARIMU_SUPPORT_PANEL is a HARIMU_UI_PACK flag (dense index 81, pin by indexOf). Only "true" enables it. */
export const SUPPORT_PANEL_FLAG = 'NEXT_PUBLIC_HARIMU_SUPPORT_PANEL';
export function supportPanelFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_SUPPORT_PANEL; } catch { return undefined; } }
export function supportPanelEnabled(value: string | undefined = supportPanelFlag()): boolean { return value === 'true'; }

/** The single external resource. Shown as a real link; its text fits the copy module's 24-character {resourceLink} cap. */
export const supportResource = { href: 'https://findahelpline.com', text: 'findahelpline.com' } as const;
const SLOT = '{resourceLink}';
/** The copy line around its {resourceLink} slot, so the link renders as an element and never as injected HTML. */
export function resourceParts(line: string): [string, string] { const i = line.indexOf(SLOT); return i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + SLOT.length)]; }
