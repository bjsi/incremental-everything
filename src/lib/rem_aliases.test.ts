/**
 * Aliases with their ids (rem_aliases.ts). Run with `npm test`.
 * "Fixed" = RemNote 1.30.12+: the bridge answers {_id: aliasId, aliasId, text}, so the
 * SDK's wrapped answer keeps the id and the internal `call` is never needed.
 * "Older" = before 1.30.12: the SDK hands back shells with no id; only `call` has it.
 * "SDK only" = no raw call, and an alias that is still a Rem (findOne finds it).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aliasesWithIds, aliasIdForText, aliasTextOf } from './rem_aliases';

const stored = [
  { aliasId: 'SVC', text: ['service power'] },
  { aliasId: 'SEA', text: ['sea margin'] },
];
const lookup = (text: any) => stored.find((a) => a.text[0] === text[0]);

const fixed: any = {
  _id: 'MARGIN',
  call: async () => {
    throw new Error('internal call used on a fixed client');
  },
  getAliases: async () => stored.map((a) => ({ _id: a.aliasId, text: a.text })),
  getOrCreateAliasWithText: async (text: any) => {
    const a = lookup(text);
    return a ? { _id: a.aliasId, text: a.text } : undefined; // undefined: the Rem's own name
  },
};
const older: any = {
  _id: 'MARGIN',
  call: async (name: string, args?: any) => {
    if (name === 'getAliases') return stored;
    if (name === 'getOrCreateAliasWithText') return lookup(args.aliasText) ?? { aliasId: 'NEW', text: args.aliasText };
  },
  // What the SDK hands back before 1.30.12: Rem shells with no id.
  getAliases: async () => stored.map((a) => ({ _id: undefined, text: a.text })),
  getOrCreateAliasWithText: async (text: any) => ({ _id: undefined, text }),
};
const sdkOnly: any = {
  _id: 'OLD',
  getAliases: async () => [{ _id: 'OLDALIAS', text: ['velho'] }],
  getOrCreateAliasWithText: async () => ({ _id: 'OLDALIAS', text: ['velho'] }),
};
const plugin: any = {
  rem: { findOne: async (id: string) => (id === 'OLDALIAS' ? { _id: id, text: ['velho'] } : undefined) },
};

describe('rem aliases', () => {
  it('lists aliases with their ids', async () => {
    assert.deepEqual(await aliasesWithIds(fixed), stored);
    assert.deepEqual(await aliasesWithIds(older), stored);
    assert.deepEqual(await aliasesWithIds(sdkOnly), [{ aliasId: 'OLDALIAS', text: ['velho'] }]);
    assert.deepEqual(await aliasesWithIds(undefined), []);
  });
  it('reads one alias, or nothing when it is gone', async () => {
    assert.deepEqual(await aliasTextOf(plugin, fixed, 'SEA'), ['sea margin']);
    assert.deepEqual(await aliasTextOf(plugin, older, 'SEA'), ['sea margin']);
    assert.equal(await aliasTextOf(plugin, older, 'GONE'), undefined);
    assert.deepEqual(await aliasTextOf(plugin, sdkOnly, 'OLDALIAS'), ['velho']);
  });
  it('finds an alias id by its text', async () => {
    assert.equal(await aliasIdForText(fixed, ['sea margin']), 'SEA');
    assert.equal(await aliasIdForText(fixed, ['Service power margin']), undefined);
    assert.equal(await aliasIdForText(older, ['sea margin']), 'SEA');
    assert.equal(await aliasIdForText(sdkOnly, ['velho']), 'OLDALIAS');
  });
});
