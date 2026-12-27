import type { SiteData, CompatibilityEntry } from './site-data.ts';
import { groupGames } from './games.ts';
import { corePluginOwners } from './platforms.ts';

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

export type Task = {
  kind:'patch'|'retest'|'update'|'device';
  id:string; rid:string; platform:string; core:string; version:string; detail:string;
};
export function buildTasks(data:Pick<SiteData,'compatibility'|'patches'|'matrix'|'cores'>) {
  const tasks:Task[]=[];
  const owners=corePluginOwners(data.matrix);
  for(const [id,g] of groupGames(data)) {
    for(const rid of g.editions) {
      const reports=g.reports.filter(r=>r.release_id===rid);
      for(const p of g.patches.filter(p=>p.releases.some(r=>r.vn_id===id && r.release_id===rid))) {
        if(!reports.length) tasks.push({kind:'patch',id,rid,platform:'',core:'',version:'',detail:p.id+' '+p.version});
      }
      for(const r of reports) {
        const key=r.emulator;
        const owner=owners.get(key);
        const info={id,rid,core:key,platform:r.platform,version:r.emulator_version??'',detail:r.architecture+' · '+r.variant};
        if(['boot_only','unplayable','flawed'].includes(r.status)) tasks.push({...info,kind:'retest'});
        if(!owner || owner.publish_blocked) continue;
        for(const pkg of data.cores.filter(c=>c.plugin_id===owner.plugin_id &&
          (key===c.plugin_id || c.implementations?.some(i=>i.plugin_id===key)))) {
          const [platform,arch]=pkg.platform.split('-');
          if(!['windows','linux','macos','android','web'].includes(platform)) continue;
          const existing=reports.filter(other=>other.platform===platform && other.emulator===key);
          if(!existing.length) tasks.push({...info,kind:'device',platform,version:pkg.version,detail:pkg.platform});
          else if(platform===r.platform && arch===r.architecture && r.emulator_version &&
            pkg.version!==r.emulator_version && !existing.some(x=>x.architecture===arch && x.emulator_version===pkg.version))
            tasks.push({...info,kind:'update',version:pkg.version,detail:pkg.platform+' · '+r.emulator_version+' → '+pkg.version});
        }
      }
    }
  }
  // Offer different games and types of help before listing additional targets.
  const unique=[...new Map(tasks.map(t=>[JSON.stringify(t),t])).values()];
  const seen=new Map<string,number>();
  const rank=(k:string)=>{
    const n=seen.get(k)??0;
    seen.set(k,n+1);
    return n;
  };
  return unique.map(task=>({task,game:rank(task.id),kind:rank(task.kind)}))
    .sort((a,b)=>a.game-b.game || a.kind-b.kind).map(item=>item.task);
}

export const authors:Record<number,string> = Object.fromEntries([
  ...[2,20,21,22,23,24,25,26,27,28,29,30,32,34,37,38,39,40].map(i=>[i,'2018wzh']),
  ...[46,47,48,49,50,52].map(i=>[i,'Hacinsl']),
]); // Public shinki-metadata issue submitters, not inferred testers.
