import { strict as assert } from 'node:assert';
import test from 'node:test';
import { displayTitle } from '../src/lib/work-titles.ts';

const work = { title: 'Himawari no Kyoukai to Nagai Natsuyasumi', alttitle: '向日葵の教会と長い夏休み', cover: null };

test('work titles follow the portal locale and keep all known search terms', () => {
  const zh = displayTitle('v10557', work, 'zh-cn');
  const en = displayTitle('v10557', work, 'en');
  const ja = displayTitle('v10557', work, 'ja');
  assert.equal(zh.title, '向日葵的教会与漫长的暑假');
  assert.equal(en.title, 'HimaNatsu: Of Churches, Sunflowers, and Long Summers');
  assert.equal(ja.title, work.alttitle);
  for (const value of [zh, en, ja]) {
    assert.deepEqual(new Set(value.aliases), new Set([work.title, work.alttitle, zh.title, en.title, '向日葵教会']));
  }
});

test('same spelling does not inherit a different ID’s translation', () => {
  const fallback = displayTitle('v999999', work, 'zh-cn');
  assert.equal(fallback.title, work.alttitle);
  assert.equal(fallback.alttitle, null);
  assert.equal(displayTitle('v999999', { ...work, alttitle: null }, 'ja').title, work.title);
});

test('edition names use only release-specific evidence', () => {
  const demo = { title: 'Sakura no Uta -To Dance Over the Cherry Blossoms- Demo', alttitle: null, cover: null };
  assert.match(displayTitle('r167628', demo, 'zh-cn').title, /Demo$/);
  assert.equal(displayTitle('r10022', work, 'zh-cn').title, work.alttitle);
});
