import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCALES, STRINGS } from '../src/lib/i18n.ts';
import { contributionPrompt, story } from '../src/lib/story.ts';

for (const locale of LOCALES) {
  test(`story and contribution routes in ${locale}`, () => {
    const copy = story[locale];
    assert.match(STRINGS[locale].home.tagline, /海市蜃楼.*故事的彼岸|蜃気楼.*物語の彼方|mirage.*far side of the story/);
    assert.equal(copy.paths.length, 3);
    assert.equal(copy.tasks.length, 3);
    for (const [i,tool] of ['shinkiemu-community','shinkiemu-patch','CoreKit SDK'].entries()) {
      const subject = '作品 · v562';
      const prompt = contributionPrompt(locale, i, subject);
      assert.ok(prompt.startsWith(subject));
      assert.ok(prompt.includes(tool));
      assert.ok(prompt.endsWith(copy.review) && copy.review.length > 0);
      assert.ok(contributionPrompt(locale, i).startsWith(copy.subject));
    }
  });
}
