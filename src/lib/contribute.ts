import type { CompatibilityEntry } from './site-data.ts';

export function resultKind(reports: CompatibilityEntry[], editions: number): CompatibilityEntry['status'] | 'patch' | 'mixed' {
  if (!reports.length) return 'patch';
  if (new Set(reports.map(r => r.release_id)).size < editions ||
      new Set(reports.map(r => r.status)).size > 1) return 'mixed';
  return reports[0].status;
}

export function normalizeName(s: string) {
  return s.normalize('NFKC').toLowerCase().replace(/[\s·＊*：:！!_.\-]/gu,'');
}

export function similar(query:string, names:string[]) {
  const q=normalizeName(query);
  if(q.length<3) return false;
  return names.some(name=>{
    const n=normalizeName(name);
    if(Math.abs(n.length-q.length)>1) return false;
    let i=0;
    while(i<q.length && q[i]===n[i]) i++;
    return q.slice(i+Number(q.length>=n.length))===n.slice(i+Number(n.length>=q.length));
  });
}

export const authors:Record<number,string> = Object.fromEntries([
  ...[2,20,21,22,23,24,25,26,27,28,29,30,32,34,37,38,39,40].map(i=>[i,'2018wzh']),
  ...[46,47,48,49,50,52].map(i=>[i,'Hacinsl']),
]); // Public shinki-metadata issue submitters, not inferred testers.
