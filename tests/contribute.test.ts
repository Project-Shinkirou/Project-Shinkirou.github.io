import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTasks, normalizeName, resultKind, similar } from '../src/lib/contribute.ts';
import { displayTitle } from '../src/lib/work-titles.ts';
import type { CompatibilityEntry, CoreRelease, MatrixCore, PatchEntry } from '../src/lib/site-data.ts';

const r = {vn_id:'v20424',release_id:'r102263',status:'completable',platform:'windows',architecture:'x86_64',emulator:'sub',emulator_version:'1'} as CompatibilityEntry;
test('a passing edition does not mask a failed or untested one',()=>{
  assert.equal(resultKind([r],1),'completable');
  assert.equal(resultKind([r],2),'mixed');
  assert.equal(resultKind([r,{...r,release_id:'r71942',status:'unplayable'}],2),'mixed');
  assert.equal(resultKind([r,{...r,platform:'android',status:'boot_only'}],1),'mixed');
  assert.equal(resultKind([],1),'patch');
});
test('common aliases and typo hints do not change the published title',()=>{
  const title=displayTitle(r.vn_id,{title:'Summer Pockets',alttitle:null,cover:null},'zh-cn');
  assert.equal(title.title,'Summer Pockets');
  assert.ok(title.aliases.includes('夏日口袋'));
  assert.ok(similar('Summer Pokets',title.aliases));
  assert.equal(normalizeName('千恋＊万花'),'千恋万花');
  assert.ok(!similar('some other work',title.aliases));
});
test('only verified package members create logical core tasks',()=>{
  const core={plugin_id:'pack',logical_cores:[{id:'sub'}]} as MatrixCore;
  const pkg={plugin_id:'pack',platform:'android-aarch64',version:'2',implementations:[{plugin_id:'sub'}]} as CoreRelease;
  const data={compatibility:[r],matrix:[core],cores:[pkg,pkg,{...pkg,platform:'web-wasm32',implementations:[]},{...pkg,platform:'windows-x86_64'}],patches:[]};
  assert.deepEqual(buildTasks(data).map(x=>x.kind).sort(),['device','update']);
  assert.deepEqual(buildTasks({...data,matrix:[{...core,publish_blocked:'pending'}]}),[]);
  assert.deepEqual(buildTasks({...data,compatibility:[r,{...r,platform:'android',architecture:'aarch64',emulator_version:'2'},{...r,emulator_version:'2'}]}),[]);
});
test('untested patch editions and failures remain separate tasks',()=>{
  const patch={id:'demo',vn_ids:[r.vn_id],releases:[{vn_id:r.vn_id,release_id:'r2'}]} as PatchEntry;
  const tasks=buildTasks({compatibility:[{...r,status:'unplayable'}],matrix:[],cores:[],patches:[patch]});
  assert.equal(tasks.find(x=>x.kind==='patch')?.rid,'r2');
  assert.equal(tasks.find(x=>x.kind==='retest')?.rid,r.release_id);
});
