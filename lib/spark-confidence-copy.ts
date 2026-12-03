/** #1565: Currency Confidence row on the Kindle Reserve Board card (docs 12.4). The curve and the bands are [ASSUMPTION] (Architect ruling on #1565), so the row says so.
 *  Band words mirror the Crown's (lib/aurelle-debasement-copy.ts crownStrip.bandLabels). All wording is new: `proposal: true`. Pure, no imports. */
export type ConfidenceBandKey = 'high' | 'middle' | 'low';
export const sparkConfidenceCopy = {
  row: 'Currency Confidence: {confidence} ({band}) [ASSUMPTION]',
  bandLabels: { high: 'Trusted', middle: 'Wavering', low: 'Shaken' } as Readonly<Record<ConfidenceBandKey, string>>,
  proposal: true,
} as const;
