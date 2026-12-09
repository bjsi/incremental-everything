/**
 * Tests for the Super Light Mode decision and for the cache seam it switches off.
 * Run with `npm test`.
 */
import './sdk_test_env';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  PHONE_MAX_SHORT_SIDE_PX,
  decideSuperLight,
  decideSuperLightForDevice,
  getSuperLightStatus,
  isSuperLightModeKnownActive,
  normalizeDeviceOverride,
  resetSuperLightModeForTests,
  resolveSuperLightMode,
} from './super_light';
import {
  allIncrementalRemKey,
  ieSettingsValuesKey,
  superLightDeviceOverrideKey,
  superLightModeOnPhonesId,
  superLightStatusKey,
} from './consts';
import {
  applyIncRemCacheChanges,
  loadIncrementalRemCache,
  removeIncrementalRemCache,
  updateIncrementalRemCache,
  writeIncRemCaches,
} from './incremental_rem/cache';

const iphone = { os: 'ios', shortSidePx: 390 };
const ipad = { os: 'ios', shortSidePx: 820 };
const androidTablet = { os: 'android', shortSidePx: 800 };
const mac = { os: 'macos', shortSidePx: 900 };

describe('decideSuperLight', () => {
  it('is on for a phone when the setting is on', () => {
    const status = decideSuperLight({ settingOn: true, override: 'auto', ...iphone });
    assert.deepEqual(status, { active: true, reason: 'phone', os: 'ios', phone: true });
  });

  it('is on for an Android phone too', () => {
    assert.equal(decideSuperLight({ settingOn: true, override: 'auto', os: 'android', shortSidePx: 412 }).active, true);
  });

  it('is off for a phone when the setting is off', () => {
    const status = decideSuperLight({ settingOn: false, override: 'auto', ...iphone });
    assert.equal(status.active, false);
    assert.equal(status.reason, 'setting-off');
    assert.equal(status.phone, true);
  });

  it('leaves tablets out', () => {
    for (const tablet of [ipad, androidTablet]) {
      const status = decideSuperLight({ settingOn: true, override: 'auto', ...tablet });
      assert.equal(status.active, false);
      assert.equal(status.reason, 'not-a-phone');
    }
  });

  it('leaves a computer out, however narrow its screen is reported', () => {
    const status = decideSuperLight({ settingOn: true, override: 'auto', os: 'macos', shortSidePx: 300 });
    assert.equal(status.active, false);
    assert.equal(status.phone, false);
  });

  it('draws the line at the short side, exclusive', () => {
    const at = (px: number) => decideSuperLight({ settingOn: true, override: 'auto', os: 'ios', shortSidePx: px }).active;
    assert.equal(at(PHONE_MAX_SHORT_SIDE_PX - 1), true);
    assert.equal(at(PHONE_MAX_SHORT_SIDE_PX), false);
  });

  it('does not take a mobile device of unknown size for a phone', () => {
    assert.equal(decideSuperLight({ settingOn: true, override: 'auto', os: 'ios', shortSidePx: undefined }).active, false);
    assert.equal(decideSuperLight({ settingOn: true, override: 'auto', os: 'ios', shortSidePx: 0 }).active, false);
  });

  it('"always" turns it on anywhere, setting off included', () => {
    const status = decideSuperLight({ settingOn: false, override: 'always', ...mac });
    assert.equal(status.active, true);
    assert.equal(status.reason, 'device-always');
  });

  it('"never" keeps a phone out with the setting on', () => {
    const status = decideSuperLight({ settingOn: true, override: 'never', ...iphone });
    assert.equal(status.active, false);
    assert.equal(status.reason, 'device-never');
  });
});

describe('decideSuperLightForDevice', () => {
  it('agrees with decideSuperLight for a known device', () => {
    const viaSize = decideSuperLight({ settingOn: true, override: 'auto', ...iphone });
    assert.deepEqual(decideSuperLightForDevice({ os: 'ios', phone: true }, true, 'auto'), viaSize);
  });
});

describe('normalizeDeviceOverride', () => {
  it('keeps the two real values and reads anything else as auto', () => {
    assert.equal(normalizeDeviceOverride('always'), 'always');
    assert.equal(normalizeDeviceOverride('never'), 'never');
    for (const junk of [undefined, null, '', 'auto', 'ALWAYS', 1, {}]) {
      assert.equal(normalizeDeviceOverride(junk), 'auto');
    }
  });
});

/** A plugin with the three storages, counting every session write. */
function fakePlugin(opts: { os?: string; settingOn?: boolean; override?: string } = {}) {
  const session = new Map<string, unknown>();
  const local = new Map<string, unknown>();
  const synced = new Map<string, unknown>();
  if (opts.settingOn !== undefined) synced.set(ieSettingsValuesKey, { [superLightModeOnPhonesId]: opts.settingOn });
  if (opts.override) local.set(superLightDeviceOverrideKey, opts.override);
  const sessionWrites: string[] = [];
  const sessionReads: string[] = [];
  const store = (map: Map<string, unknown>) => ({
    get: async (key: string) => map.get(key),
    set: async (key: string, value: unknown) => void map.set(key, value),
  });
  const plugin: any = {
    app: { getOperatingSystem: async () => opts.os ?? 'macos' },
    storage: {
      getSession: async (key: string) => {
        sessionReads.push(key);
        return session.get(key);
      },
      setSession: async (key: string, value: unknown) => {
        sessionWrites.push(key);
        session.set(key, value);
      },
      getLocal: store(local).get,
      setLocal: store(local).set,
      getSynced: store(synced).get,
      setSynced: store(synced).set,
    },
    powerup: {
      getPowerupByCode: async () => {
        throw new Error('the IncRem powerup must not be read in Super Light Mode');
      },
    },
  };
  return { plugin, session, sessionWrites, sessionReads };
}

describe('resolveSuperLightMode', () => {
  beforeEach(() => resetSuperLightModeForTests());

  it('publishes the decision, and other frames read it instead of deciding again', async () => {
    const index = fakePlugin({ override: 'always' });
    const status = await resolveSuperLightMode(index.plugin);
    assert.equal(status.active, true);
    assert.deepEqual(index.session.get(superLightStatusKey), status);
    assert.equal(isSuperLightModeKnownActive(), true);

    // Another frame: same session storage, its own module state, and an override
    // changed since the index decided. The published decision still holds.
    resetSuperLightModeForTests();
    assert.equal(isSuperLightModeKnownActive(), false);
    const frame = fakePlugin({ override: 'never' });
    frame.session.set(superLightStatusKey, status);
    assert.deepEqual(await getSuperLightStatus(frame.plugin), status);
    assert.equal(isSuperLightModeKnownActive(), true);
  });

  it('a frame that outran the index decides for itself', async () => {
    const frame = fakePlugin({ override: 'always' });
    assert.equal((await getSuperLightStatus(frame.plugin)).active, true);
  });

  it('stays off when the operating system cannot be read', async () => {
    const { plugin } = fakePlugin({ settingOn: true });
    plugin.app.getOperatingSystem = async () => {
      throw new Error('no bridge');
    };
    assert.equal((await resolveSuperLightMode(plugin)).active, false);
  });

  it('is off by default', async () => {
    const { plugin } = fakePlugin();
    const status = await resolveSuperLightMode(plugin);
    assert.equal(status.active, false);
    assert.equal(status.reason, 'setting-off');
  });
});

describe('the IncRem cache seam in Super Light Mode', () => {
  const incRem: any = { remId: 'a', nextRepDate: 1, priority: 10, history: [] };

  it('writes nothing and reads nothing', async () => {
    resetSuperLightModeForTests({ active: true, reason: 'device-always', os: 'ios', phone: true });
    const { plugin, sessionWrites, sessionReads } = fakePlugin();
    await writeIncRemCaches(plugin, [incRem]);
    await updateIncrementalRemCache(plugin, incRem);
    await applyIncRemCacheChanges(plugin, new Map([['a', incRem]]));
    await removeIncrementalRemCache(plugin, 'a');
    assert.deepEqual(await loadIncrementalRemCache(plugin), []);
    assert.deepEqual(sessionWrites, []);
    assert.equal(sessionReads.includes(allIncrementalRemKey), false);
  });

  it('still writes outside the mode', async () => {
    resetSuperLightModeForTests({ active: false, reason: 'setting-off', os: 'macos', phone: false });
    const { plugin, session } = fakePlugin();
    await writeIncRemCaches(plugin, [incRem]);
    assert.deepEqual(session.get(allIncrementalRemKey), [incRem]);
  });
});
