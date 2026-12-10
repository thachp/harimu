import { env } from 'cloudflare:workers';
import { getDatabase } from '@/lib/db';
import { battleTerrainEnabled, stagingDefenseAt } from '@/lib/army-battle'; // #1566
import { flagOn } from '@/lib/flag-pack.mjs';
import { foggedSquares } from '@/lib/korund-map-fog';
import { readWorldSquares, mapWidth, mapHeight, publishedAcquisitionRules, publishedZoneLabels, climatePhrase, CLIMATE_BIOME_FLAG, SEA_LANES_FLAG } from '@/lib/map-zones';

const publicCache = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

// Public, read-only world geography (#66). Cacheable at the edge.
// #1381: with the fog flag on, every response is private (no shared cache). A signed-in Korund viewer also gets only Korund and adjacent squares.
export async function GET(request: Request) {
  const db = await getDatabase();
  const { squares, source } = await readWorldSquares(db);
  const view = await foggedSquares(request, squares, env, db);
  // #1566: when battle terrain (and army battles) are on, attach the same fortification + terrain points resolveBattle uses. Off: payload is byte-identical.
  const payload = battleTerrainEnabled(env)
    ? view.squares.map(s => { const d = stagingDefenseAt(s); return { ...s, terrainBonusPct: d.terrainBonusPct, fortificationBonusPct: d.fortificationBonusPct, defenseBonusPct: d.defenseBonusPct }; })
    : view.squares;
  // #1632: docs §6.2 climate / biome on block squares only. Off: `payload` is returned unchanged, so the body stays byte-identical.
  const labeled = flagOn(env, CLIMATE_BIOME_FLAG)
    ? payload.map(s => {
        const climate = climatePhrase(s.x, s.y);
        return climate ? { ...s, climate } : s;
      })
    : payload;
  // #1628: fogged only when the Korund mask actually dropped squares. Other viewers, and the flag off, omit the key so the body stays byte-identical.
  const fogged = view.squares.length < squares.length;
  // #1675: sea_lanes joins zones/rules only when the client flag is on. Off: both objects stay the four zones, so the body stays byte-identical.
  const sea = flagOn(env, SEA_LANES_FLAG);
  return Response.json({ width: mapWidth, height: mapHeight, zones: publishedZoneLabels(sea), rules: publishedAcquisitionRules(sea), source, ...(fogged ? { fogged: true } : {}), squares: labeled },
    { headers: { 'Cache-Control': view.private ? 'private, no-store' : publicCache } });
}
