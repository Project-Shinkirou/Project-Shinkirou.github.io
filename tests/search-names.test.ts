import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displayTitle } from '../src/lib/work-titles.ts';
import { containsName, searchNames } from '../src/lib/search-names.ts';
import type { VndbTitle } from '../src/lib/site-data.ts';

const snapshot = JSON.parse(readFileSync(new URL('../build/search-aliases.json', import.meta.url),'utf8'));
const works = Object.entries(snapshot.works as Record<string, VndbTitle['searchAliases']>).map(([id,searchAliases])=>{
  const source={title:id,alttitle:null,cover:null,searchAliases};
  const work=displayTitle(id,source,'zh-cn');
  return {id,names:work.aliases,search:work.aliases.join(' ').toLowerCase()};
});

test('search-only names include Bangumi nicknames, VNDB aliases and curated abbreviations',()=>{
  for (const [q,id] of Object.entries({
    '夏之宝箱':'v20424','夏日桌球':'v20424','映之蓝':'v20424','SP':'v20424','Samapoke':'v20424',
    '樱摸鱼':'v22313','白二':'v7771','ＷＡ２':'v7771','WA2MAS':'v16493','近月':'v10680',
    '近月2':'v15293','E17':'v17','Ｓ；Ｇ ０':'v17102','千恋万花':'v19073','C;C':'v14018','CC':'v66',
    '融化的风花与白兔':'v60331','L3J':'v56650','夏空的英仙座':'v10597',
  })) assert.equal(searchNames(works,q)[0]?.id,id,q);
  assert.equal(searchNames(works,'...').length,0);
  assert.ok(containsName('千恋＊万花','千恋万花'));
  assert.ok(!containsName('夏日\n口袋','夏日口袋'));
});

test('alias collisions show all exact works and never overwrite displayed titles',()=>{
  const rows=['a','b','c'].map(id=>({id,names:[id==='c'?'Summer':'SUM'],search:'sum'}));
  assert.deepEqual(searchNames(rows,'sum').map(w=>w.id),['a','b']);
  const work=displayTitle('v20424',{title:'Summer Pockets',alttitle:null,cover:null,searchAliases:snapshot.works.v20424},'zh-cn');
  assert.equal(work.title,'Summer Pockets');
  assert.equal(snapshot.works.v16493.bangumi['424578'],undefined);
});
