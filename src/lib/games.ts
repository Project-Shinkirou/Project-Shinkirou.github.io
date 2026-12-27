import type { SiteData, CompatibilityEntry, PatchEntry } from './site-data.ts';

export function groupGames(data: Pick<SiteData, 'compatibility' | 'patches'>) {
  const games = new Map<string, { reports: CompatibilityEntry[]; patches: PatchEntry[]; editions: Set<string> }>();
  function game(id: string) {
    if (!games.has(id)) games.set(id, { reports: [], patches: [], editions: new Set() });
    return games.get(id)!;
  }
  for (const report of data.compatibility) {
    const entry = game(report.vn_id);
    entry.reports.push(report);
    entry.editions.add(report.release_id);
  }
  for (const patch of data.patches) {
    for (const id of patch.vn_ids) game(id).patches.push(patch);
    for (const release of patch.releases) game(release.vn_id).editions.add(release.release_id);
  }
  for (const entry of games.values()) {
    entry.reports.sort((a,b) => b.updated_at_unix_ms - a.updated_at_unix_ms);
  }
  return games;
}
