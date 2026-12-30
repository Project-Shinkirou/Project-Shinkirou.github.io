import { test } from 'node:test';
import assert from 'node:assert/strict';
import { player } from '../src/lib/player.ts';
import { LOCALES } from '../src/lib/i18n.ts';

test('each portal language describes the enhancements and all five community actions', () => {
  for (const locale of LOCALES) {
    const copy = player[locale];
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(player.en).sort());
    assert.equal(copy.links.length, 5);
    assert.equal(new Set(copy.links).size, copy.links.length);
    for (const text of [copy.detail, copy.filters, copy.browser, copy.browserBody, copy.browserGuide, copy.translationInfo, copy.guide, copy.note, ...copy.links]) {
      assert.ok(text.trim(), locale);
    }
  }
});
