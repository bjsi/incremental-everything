/**
 * Tests for what Light Mode no longer pays for: the mode decided once per run, the
 * document scope without per-Rem relationship calls, the editor badge's cheap-first
 * read, the due count, and the IncRem rank the Light Mode priority popup shows.
 * Run with `npm test`.
 */
import './sdk_test_env';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeShouldUseLightMode,
  lightModeIfKnown,
  resetLightModeForTests,
  resolveLightMode,
  shouldUseLightMode,
} from './mobileUtils';
import { resetSuperLightModeForTests } from './super_light';
import {
  alwaysUseLightModeOnMobileId,
  alwaysUseLightModeOnWebId,
  ieSettingsValuesKey,
  lightModeStatusKey,
  performanceModeId,
  priorityEditorDisplayModeId,
} from './consts';
import { buildLightScope, referencedRemIds } from './scope_helpers';
import { countDueIncRems } from './session_helpers';
import { readPriorityEditorRem } from './priority_editor_read';
import { rankIncRemAmong } from './inc_rem_rank';
import { calculateRelativePercentile } from './utils';

/** A plugin with storages and the two device questions, counting every call made. */
function fakePlugin(opts: { os?: string; platform?: string; settings?: Record<string, unknown> } = {}) {
  const session = new Map<string, unknown>();
  const synced = new Map<string, unknown>();
  synced.set(ieSettingsValuesKey, opts.settings ?? {});
  const calls: string[] = [];
  const plugin: any = {
    app: {
      getOperatingSystem: async () => (calls.push('os'), opts.os ?? 'macos'),
      getPlatform: async () => (calls.push('platform'), opts.platform ?? 'app'),
    },
    kb: {
      getCurrentKnowledgeBaseData: async () => ({ _id: 'kb' }),
      isPrimaryKnowledgeBase: async () => true,
    },
    storage: {
      getSession: async (key: string) => (calls.push(`getSession:${key}`), session.get(key)),
      setSession: async (key: string, value: unknown) => void session.set(key, value),
      getLocal: async () => undefined,
      setLocal: async () => undefined,
      getSynced: async (key: string) => (calls.push(`getSynced:${key}`), synced.get(key)),
      setSynced: async (key: string, value: unknown) => void synced.set(key, value),
    },
    powerup: { getPowerupSlotByCode: async () => ({ _id: 'slot-next-rep' }) },
    rem: { findOne: async () => undefined },
  };
  return { plugin, session, calls };
}

const reset = () => {
  resetLightModeForTests();
  // Super Light off and known, so it adds no call of its own.
  resetSuperLightModeForTests({ active: false, reason: 'setting-off', os: 'macos', phone: false });
};

describe('the Light Mode decision', () => {
  beforeEach(reset);

  it('is Light with the setting on Light, on Full with it on Full on a computer', async () => {
    assert.equal(await computeShouldUseLightMode(fakePlugin({ settings: { [performanceModeId]: 'light' } }).plugin), true);
    assert.equal(await computeShouldUseLightMode(fakePlugin({ settings: { [performanceModeId]: 'full' } }).plugin), false);
  });

  it('is Light on a phone and in the browser unless those rules are off', async () => {
    const full = { [performanceModeId]: 'full' };
    assert.equal(await computeShouldUseLightMode(fakePlugin({ os: 'ios', settings: full }).plugin), true);
    assert.equal(await computeShouldUseLightMode(fakePlugin({ platform: 'web', settings: full }).plugin), true);
    assert.equal(
      await computeShouldUseLightMode(
        fakePlugin({ os: 'ios', settings: { ...full, [alwaysUseLightModeOnMobileId]: false } }).plugin
      ),
      false
    );
    assert.equal(
      await computeShouldUseLightMode(
        fakePlugin({ platform: 'web', settings: { ...full, [alwaysUseLightModeOnWebId]: false } }).plugin
      ),
      false
    );
  });

  it('is made once by the index: later questions make no call at all', async () => {
    const { plugin, session, calls } = fakePlugin({ os: 'ios', settings: { [performanceModeId]: 'full' } });
    assert.equal(lightModeIfKnown(), undefined);
    assert.equal(await resolveLightMode(plugin), true);
    assert.deepEqual(session.get(lightModeStatusKey), { light: true });
    assert.equal(lightModeIfKnown(), true);

    calls.length = 0;
    for (let i = 0; i < 20; i++) assert.equal(await shouldUseLightMode(plugin), true);
    assert.deepEqual(calls, []);
  });

  it('stays what it was when the setting changes mid-session', async () => {
    const settings: Record<string, unknown> = { [performanceModeId]: 'light' };
    const { plugin } = fakePlugin({ settings });
    await resolveLightMode(plugin);
    settings[performanceModeId] = 'full';
    assert.equal(await shouldUseLightMode(plugin), true);
    assert.equal(await computeShouldUseLightMode(plugin), false); // what a reload would give
  });

  it('another frame reads what the index published, once', async () => {
    const { plugin, session, calls } = fakePlugin({ settings: { [performanceModeId]: 'light' } });
    session.set(lightModeStatusKey, { light: false }); // the index's answer wins over the setting
    const answers = await Promise.all([shouldUseLightMode(plugin), shouldUseLightMode(plugin)]);
    assert.deepEqual(answers, [false, false]);
    assert.equal(await shouldUseLightMode(plugin), false);
    assert.deepEqual(calls, [`getSession:${lightModeStatusKey}`]);
  });

  it('a frame that outran the index decides for itself', async () => {
    const { plugin } = fakePlugin({ settings: { [performanceModeId]: 'full' } });
    assert.equal(await shouldUseLightMode(plugin), false);
    assert.equal(lightModeIfKnown(), false);
  });
});

/** A Rem for the scope tests, counting the relationship calls made on it. */
function fakeRem(id: string, over: Record<string, unknown> = {}, counter?: { n: number }) {
  const call = <T,>(value: T) => async () => {
    if (counter) counter.n++;
    return value;
  };
  return {
    _id: id,
    text: [] as unknown[],
    backText: undefined as unknown,
    parent: null as string | null,
    getDescendants: call([] as unknown[]),
    allRemInDocumentOrPortal: call([] as unknown[]),
    allRemInFolderQueue: call([] as unknown[]),
    getSources: call([] as unknown[]),
    taggedRem: call([] as unknown[]),
    remsReferencingThis: call([] as unknown[]),
    remsBeingReferenced: async () => {
      throw new Error('the light scope reads references from the text, not from RemNote');
    },
    ...over,
  };
}

describe('referencedRemIds', () => {
  it('finds reference elements at any depth and nothing else', () => {
    const text = ['plain ', { i: 'q', _id: 'a' }, { i: 'm', text: 'bold' }, [{ i: 'q', _id: 'b' }], { i: 'i', _id: 'img' }];
    assert.deepEqual([...referencedRemIds(text)].sort(), ['a', 'b']);
    assert.equal(referencedRemIds(undefined).size, 0);
  });
});

describe('buildLightScope', () => {
  it('covers the document, its portals and folder queue without a call per Rem', async () => {
    const perRem = { n: 0 };
    const children = Array.from({ length: 500 }, (_, i) => fakeRem(`c${i}`, {}, perRem));
    const top = fakeRem('doc', {
      getDescendants: async () => children,
      allRemInDocumentOrPortal: async () => [fakeRem('in-portal', {}, perRem)],
      allRemInFolderQueue: async () => [fakeRem('in-folder-queue', {}, perRem)],
    });
    const { plugin } = fakePlugin();
    plugin.rem.findOne = async (id: string) => (id === 'doc' ? top : undefined);

    const scope = await buildLightScope(plugin, 'doc');
    assert.equal(scope.size, 503);
    assert.ok(scope.has('doc') && scope.has('c499') && scope.has('in-portal') && scope.has('in-folder-queue'));
    assert.equal(perRem.n, 0, 'no relationship call on the Rems inside the document');
  });

  it('follows the references in a Priority Review Document without asking RemNote', async () => {
    // Each child of such a document is a reference to one of its items.
    const children = ['item-1', 'item-2'].map((id, i) => fakeRem(`row${i}`, { text: [{ i: 'q', _id: id }] }));
    const top = fakeRem('review-doc', { getDescendants: async () => children });
    const { plugin } = fakePlugin();
    plugin.rem.findOne = async () => top;

    const scope = await buildLightScope(plugin, 'review-doc');
    assert.ok(scope.has('item-1') && scope.has('item-2'));
  });

  it("takes the document's own sources, tagged Rems and backlinks", async () => {
    const pdf = fakeRem('pdf', { getDescendants: async () => [fakeRem('highlight')] });
    const top = fakeRem('doc', {
      getSources: async () => [pdf],
      taggedRem: async () => [fakeRem('instance')],
      remsReferencingThis: async () => [
        fakeRem('mention'),
        // A next-repetition-date slot pointing here stands for its Incremental Rem.
        fakeRem('date-row', { text: [{ i: 'q', _id: 'slot-next-rep' }], parent: 'due-that-day' }),
      ],
    });
    const { plugin } = fakePlugin();
    plugin.rem.findOne = async () => top;

    const scope = await buildLightScope(plugin, 'doc');
    for (const id of ['pdf', 'highlight', 'instance', 'mention', 'due-that-day']) {
      assert.ok(scope.has(id), `${id} is in the scope`);
    }
    assert.ok(!scope.has('date-row'));
  });

  it('is empty for a document that is gone', async () => {
    const { plugin } = fakePlugin();
    assert.equal((await buildLightScope(plugin, 'missing')).size, 0);
  });
});

describe('countDueIncRems', () => {
  const now = 1_000;
  const incRems = [
    { remId: 'due-in', nextRepDate: 900 },
    { remId: 'due-out', nextRepDate: 900 },
    { remId: 'later-in', nextRepDate: 2_000 },
  ];
  it('counts what is due, in the scope when there is one', () => {
    assert.equal(countDueIncRems(incRems, null, now), 2);
    assert.equal(countDueIncRems(incRems, new Set(['due-in', 'later-in']), now), 1);
    assert.equal(countDueIncRems(incRems, new Set(), now), 0);
  });
});

describe('readPriorityEditorRem', () => {
  beforeEach(reset);

  /** A Rem that fails the test if anything beyond the cheap facts is asked of it. */
  function plainRem(calls: string[], over: Record<string, unknown> = {}) {
    return {
      _id: 'rem',
      parent: 'parent',
      hasPowerup: async (code: string) => (calls.push(`hasPowerup:${code}`), false),
      getCards: async () => (calls.push('getCards'), []),
      getPowerupProperty: async () => {
        throw new Error('a Rem the badge does not draw must not have its slots read');
      },
      ...over,
    };
  }

  it('stops after the cheap facts for a Rem that is neither incremental nor a card', async () => {
    const calls: string[] = [];
    const { plugin } = fakePlugin();
    let finds = 0;
    plugin.rem.findOne = async () => (finds++, plainRem(calls));

    const data = await readPriorityEditorRem(plugin, 'rem');
    assert.equal(data?.drawn, false);
    assert.equal(data?.displayMode, 'all');
    assert.equal(finds, 1, 'no ancestor was fetched');
    assert.deepEqual(calls.sort(), ['getCards', 'hasPowerup:cardPriority', 'hasPowerup:incremental'].sort());
  });

  it('asks nothing about cards in "IncRem only" mode for a Rem that is not incremental', async () => {
    const calls: string[] = [];
    const { plugin } = fakePlugin({ settings: { [priorityEditorDisplayModeId]: 'incRemOnly' } });
    plugin.rem.findOne = async () => plainRem(calls);
    const data = await readPriorityEditorRem(plugin, 'rem');
    assert.equal(data?.drawn, false);
    assert.deepEqual(calls, ['hasPowerup:incremental']);
  });

  it('draws nothing when the widget is switched off', async () => {
    const calls: string[] = [];
    const { plugin } = fakePlugin({ settings: { [priorityEditorDisplayModeId]: 'disable' } });
    plugin.rem.findOne = async () => plainRem(calls);
    const data = await readPriorityEditorRem(plugin, 'rem');
    assert.equal(data?.drawn, false);
    assert.ok(!calls.includes('getCards'));
  });

  it('returns null for a Rem that is gone', async () => {
    assert.equal(await readPriorityEditorRem(fakePlugin().plugin, 'rem'), null);
  });
});

describe('rankIncRemAmong', () => {
  const items = [
    { remId: 'a', priority: 10 },
    { remId: 'b', priority: 20 },
    { remId: 'c', priority: 20 },
    { remId: 'd', priority: 90 },
  ];

  it('agrees with the "% KB" the answer buttons show for the stored priority', () => {
    for (const item of items) {
      assert.equal(rankIncRemAmong(items, item.remId, item.priority)?.percent, calculateRelativePercentile(items, item.remId));
    }
    assert.deepEqual(rankIncRemAmong(items, 'a', 10), { percent: 25, total: 4 });
  });

  it('follows the slider: the Rem is ranked at the value given, not the stored one', () => {
    assert.equal(rankIncRemAmong(items, 'a', 95)?.percent, 100);
    assert.equal(rankIncRemAmong(items, 'd', 5)?.percent, 25);
  });

  it('ranks a Rem the list does not hold yet as one more item', () => {
    assert.deepEqual(rankIncRemAmong(items, 'new', 15), { percent: 40, total: 5 });
  });

  it('ranks within the document when a scope is given', () => {
    const scope = new Set(['a', 'd', 'not-an-increm']);
    assert.deepEqual(rankIncRemAmong(items, 'd', 90, scope), { percent: 100, total: 2 });
    // A Rem outside the document has no place in it.
    assert.equal(rankIncRemAmong(items, 'b', 20, scope), null);
  });

  it('has nothing to say with fewer than two Rems, or with no list', () => {
    assert.equal(rankIncRemAmong([{ remId: 'a', priority: 10 }], 'a', 10), null);
    assert.equal(rankIncRemAmong(items, 'a', 10, new Set(['a'])), null);
    assert.equal(rankIncRemAmong(null, 'a', 10), null);
    assert.equal(rankIncRemAmong(items, undefined, 10), null);
  });

  it('leaves the list it was given untouched', () => {
    const copy = JSON.stringify(items);
    rankIncRemAmong(items, 'new', 15);
    rankIncRemAmong(items, 'a', 99);
    assert.equal(JSON.stringify(items), copy);
  });
});
