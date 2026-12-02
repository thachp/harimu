/** #1548: client-safe formatter for the newcomer-shield notice. No server imports; the army card and military panel pass the API payload strings. endsAt is unix seconds. */
export const newcomerShieldLine = (s: { label: string; banner: string; endsAt: number }) => `${s.label}. ${s.banner} ${new Date(s.endsAt * 1000).toISOString()}`;
