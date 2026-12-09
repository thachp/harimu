// #1613: the Kindle "Local" honor line on the citizen card. Shown only when GET /api/citizen sent kindleLocal: true (flag on, Kindle, one election cycle lived).
import { kindleLocalCopy } from '@/lib/kindle-local';

export function KindleLocalLine({ local }: { local?: boolean | null }) {
  if (local !== true) return null;
  return <p className="kindle-local" role="status" aria-label="Local">{kindleLocalCopy.line} {kindleLocalCopy.note}</p>;
}
