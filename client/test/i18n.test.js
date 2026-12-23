import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dictionaries } from '../src/i18n.js';

test('Romanian and English have the same keys', () => {
  const { ro, en } = dictionaries;
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(ro), keys(en));
  assert.deepEqual(keys(ro.errors), keys(en.errors));
});
