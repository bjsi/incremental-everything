// lib/super_light.ts
//
// Super Light Mode: the plugin on a phone, for a knowledge base large enough that the
// phone app runs out of memory in the flashcard queue (Dec 2026, iOS, 459k Rems).
//
// Light Mode only leaves out the card-priority cache. On a phone it still loaded the
// IncRem cache at startup (taggedRem() on every IncRem, ~8 MB into session storage),
// built the document scope at every queue entry (descendants, portals, and four
// relationship calls per Rem), and refilled the IncRem prefetch on every card.
//
// In Super Light Mode:
//  - no cache of any kind: neither the card-priority cache nor the IncRem cache is
//    loaded or written (lib/incremental_rem/cache.ts is the one seam);
//  - no Incremental Rems in the queue: the GetNextCard callback and the queue widgets
//    are not registered, so the phone queue is flashcards only;
//  - QueueEnter / QueueExit only record which queue is open and the session record;
//  - none of the background work that serves a computer (bridges, window presence,
//    startup scans).
// What stays is everything that reads one Rem: making a Rem incremental, priorities,
// rescheduling, extracts, the priority badges. Priorities show as absolute values.
//
// The mode is decided ONCE, by the index at activation (resolveSuperLightMode), since
// it decides what gets registered. Every other frame reads what the index published,
// so a setting changed mid-session cannot leave the frames disagreeing with it.

import { RNPlugin } from '@remnote/plugin-sdk';
import {
  superLightDeviceOverrideKey,
  superLightModeOnPhonesId,
  superLightStatusKey,
} from './consts';
import { getIESetting } from './settings';

/** This device's own choice; 'auto' follows the setting on phones. */
export type SuperLightDeviceOverride = 'auto' | 'always' | 'never';

export type SuperLightReason =
  /** The setting is on and this device is a phone. */
  | 'phone'
  /** Forced on for this device. */
  | 'device-always'
  /** Forced off for this device. */
  | 'device-never'
  /** The setting is on, but this is not a phone. */
  | 'not-a-phone'
  /** The setting is off. */
  | 'setting-off';

export interface SuperLightStatus {
  active: boolean;
  reason: SuperLightReason;
  os: string;
  phone: boolean;
}

/** Below this, in CSS pixels on the shorter side, a touch device is a phone. */
export const PHONE_MAX_SHORT_SIDE_PX = 600;

/**
 * The decision itself, apart from where its inputs come from (tested in
 * super_light.test.ts).
 */
export function decideSuperLight(input: {
  settingOn: boolean;
  override: SuperLightDeviceOverride;
  os: string;
  shortSidePx: number | undefined;
}): SuperLightStatus {
  const mobile = input.os === 'ios' || input.os === 'android';
  const phone =
    mobile && typeof input.shortSidePx === 'number' && input.shortSidePx > 0
      ? input.shortSidePx < PHONE_MAX_SHORT_SIDE_PX
      : false;
  return decideSuperLightForDevice({ os: input.os, phone }, input.settingOn, input.override);
}

/**
 * The same decision for a device already known to be a phone or not: what the
 * settings popup shows for "after a reload" while the user changes the two inputs.
 */
export function decideSuperLightForDevice(
  device: { os: string; phone: boolean },
  settingOn: boolean,
  override: SuperLightDeviceOverride
): SuperLightStatus {
  const base = { os: device.os, phone: device.phone };
  if (override === 'always') return { ...base, active: true, reason: 'device-always' };
  if (override === 'never') return { ...base, active: false, reason: 'device-never' };
  if (!settingOn) return { ...base, active: false, reason: 'setting-off' };
  return device.phone
    ? { ...base, active: true, reason: 'phone' }
    : { ...base, active: false, reason: 'not-a-phone' };
}

export function normalizeDeviceOverride(raw: unknown): SuperLightDeviceOverride {
  return raw === 'always' || raw === 'never' ? raw : 'auto';
}

/**
 * The display's shorter side. `window.screen` describes the device in a plugin frame
 * too (the frame's own viewport says nothing). Android swaps width and height when
 * the device turns, iOS does not, hence the minimum.
 */
function shortSidePx(): number | undefined {
  try {
    const s = typeof window !== 'undefined' ? window.screen : undefined;
    if (!s || !Number.isFinite(s.width) || !Number.isFinite(s.height)) return undefined;
    return Math.min(s.width, s.height);
  } catch {
    return undefined;
  }
}

async function detectOs(plugin: RNPlugin): Promise<string> {
  try {
    return await plugin.app.getOperatingSystem();
  } catch {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    if (/android/i.test(ua)) return 'android';
    if (/iPad|iPhone|iPod/.test(ua)) return 'ios';
    return 'unknown';
  }
}

export async function getSuperLightDeviceOverride(plugin: RNPlugin): Promise<SuperLightDeviceOverride> {
  try {
    return normalizeDeviceOverride(await plugin.storage.getLocal(superLightDeviceOverrideKey));
  } catch {
    return 'auto';
  }
}

export async function setSuperLightDeviceOverride(
  plugin: RNPlugin,
  value: SuperLightDeviceOverride
): Promise<void> {
  await plugin.storage.setLocal(superLightDeviceOverrideKey, value === 'auto' ? undefined : value);
}

/** What the mode WOULD be if the plugin were loaded now. Reads; publishes nothing. */
export async function computeSuperLightStatus(plugin: RNPlugin): Promise<SuperLightStatus> {
  const [os, override, settingOn] = await Promise.all([
    detectOs(plugin),
    getSuperLightDeviceOverride(plugin),
    getIESetting(plugin, superLightModeOnPhonesId).catch(() => false),
  ]);
  return decideSuperLight({ settingOn: !!settingOn, override, os, shortSidePx: shortSidePx() });
}

/** This frame's copy of the decision. Never changes once set: a change needs a reload. */
let resolved: SuperLightStatus | undefined;
let resolving: Promise<SuperLightStatus> | undefined;

/**
 * Index only, first thing in onActivate: decides the mode for this run and publishes
 * it for the other frames. Fails to "off", so a read error leaves the plugin as it was.
 */
export async function resolveSuperLightMode(plugin: RNPlugin): Promise<SuperLightStatus> {
  let status: SuperLightStatus;
  try {
    status = await computeSuperLightStatus(plugin);
  } catch (err) {
    console.warn('[SuperLight] could not decide the mode, staying out of it:', err);
    status = { active: false, reason: 'setting-off', os: 'unknown', phone: false };
  }
  resolved = status;
  try {
    await plugin.storage.setSession(superLightStatusKey, status);
  } catch (err) {
    console.warn('[SuperLight] could not publish the mode:', err);
  }
  console.log(
    `[SuperLight] ${status.active ? 'ON' : 'off'} (${status.reason}; os ${status.os}, ` +
      `${status.phone ? 'phone' : 'not a phone'}, short side ${shortSidePx() ?? '?'}px)`
  );
  return status;
}

/**
 * The mode of this run, in any frame. The index answers from memory. Another frame
 * reads what the index published, once; if nothing was published (the frame outran
 * the index) it decides for itself, with the same inputs.
 */
export async function getSuperLightStatus(plugin: RNPlugin): Promise<SuperLightStatus> {
  if (resolved) return resolved;
  if (!resolving) {
    resolving = (async () => {
      try {
        const published = await plugin.storage.getSession<SuperLightStatus>(superLightStatusKey);
        if (published && typeof published.active === 'boolean') return published;
      } catch {
        /* decide here */
      }
      try {
        return await computeSuperLightStatus(plugin);
      } catch {
        return { active: false, reason: 'setting-off', os: 'unknown', phone: false } as SuperLightStatus;
      }
    })().then((status) => {
      resolved = status;
      return status;
    });
  }
  return resolving;
}

export async function isSuperLightMode(plugin: RNPlugin): Promise<boolean> {
  return (await getSuperLightStatus(plugin)).active;
}

/**
 * For code that cannot await (the cache writers' fast path, event hot paths). False
 * until this frame knows the mode; the index knows it before anything is registered.
 */
export function isSuperLightModeKnownActive(): boolean {
  return resolved?.active === true;
}

/** For tests. */
export function resetSuperLightModeForTests(status?: SuperLightStatus): void {
  resolved = status;
  resolving = undefined;
}

/** One line for the user, e.g. in the startup toast and the settings popup. */
export function describeSuperLightStatus(status: SuperLightStatus): string {
  switch (status.reason) {
    case 'phone':
      return 'On: this is a phone and the setting is on.';
    case 'device-always':
      return 'On: forced on for this device.';
    case 'device-never':
      return 'Off: switched off for this device.';
    case 'not-a-phone':
      return 'Off: the setting is on, but this device is not a phone.';
    default:
      return 'Off: the setting is off.';
  }
}

export const SUPER_LIGHT_UNAVAILABLE =
  'Not available in Super Light Mode on this device. It covers the whole knowledge base, ' +
  'which this mode leaves for the computer.';
