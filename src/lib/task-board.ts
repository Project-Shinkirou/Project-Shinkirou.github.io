import { latestCoreRelease, type CoreRelease, type SiteData } from './site-data.ts';
import { groupGames } from './games.ts';
import { corePluginOwners } from './platforms.ts';

export type Task = {
  kind:'patch'|'retest'|'update'|'device';
  id:string; rid:string; platform:string; core:string; version:string; detail:string;
};
export function buildTasks(data:Pick<SiteData,'compatibility'|'patches'|'matrix'|'cores'>) {
  const tasks:Task[]=[];
  const owners=corePluginOwners(data.matrix);
  // Select the current package before checking logical membership. A retired
  // implementation must not reappear through an older release.
  const current=new Map<string,Map<string,CoreRelease>>();
  for(const pkg of data.cores){
    const targets=current.get(pkg.plugin_id)??new Map<string,CoreRelease>();
    const prior=targets.get(pkg.platform);
    targets.set(pkg.platform,prior?latestCoreRelease([prior,pkg])!:pkg);
    current.set(pkg.plugin_id,targets);
  }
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
        for(const pkg of current.get(owner.plugin_id)?.values()??[]){
          if(key!==pkg.plugin_id && !pkg.implementations?.some(i=>i.plugin_id===key)) continue;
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
  const merged=new Map<string,Task>();
  for(const task of tasks){
    const key=task.kind==='device'
      ? JSON.stringify([task.id,task.rid,task.platform,task.core,task.version])
      : JSON.stringify(task);
    const existing=merged.get(key);
    if(!existing) merged.set(key,task);
    else if(task.kind==='device' && !existing.detail.split(' / ').includes(task.detail))
      existing.detail+=' / '+task.detail;
  }
  const unique=[...merged.values()];
  const seen=new Map<string,number>();
  const rank=(k:string)=>{
    const n=seen.get(k)??0;
    seen.set(k,n+1);
    return n;
  };
  return unique.map(task=>({task,game:rank(task.id),kind:rank(task.kind)}))
    .sort((a,b)=>a.game-b.game || a.kind-b.kind).map(item=>item.task);
}
