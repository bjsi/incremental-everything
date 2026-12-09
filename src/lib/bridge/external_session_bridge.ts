import { AppEvents, PluginRem, ReactRNPlugin, RNPlugin } from '@remnote/plugin-sdk';
import { dismissedPowerupCode, powerupCode } from '../consts';
import { firstTime, reply, unwrap } from './external_priority_bridge';
import { getIncrementalRemFromRem, initIncrementalRem } from '../incremental_rem';
import { removeIncrementalRemCache } from '../incremental_rem/cache';
import { IncrementalRep } from '../incremental_rem/types';
import { getDismissedHistoryFromRem, transferToDismissed } from '../dismissed';
import { addExternalSessionRep } from '../history_edit';
import { addToIncrementalHistory } from '../history_utils';

/**
 * Study sessions done outside RemNote, logged by other plugins (e.g. an
 * importer recording the time spent on an exam it imports). Same channel and
 * conventions as the priority bridge (external_priority_bridge.ts); documented
 * in docs/Priority-Bridge-for-Other-Plugins.md.
 *
 * The session becomes an 'externalRep' entry, the same as "Add session" in the
 * Repetition History popup, so it counts in the Study Dashboard on its own day.
 * Where it goes depends on what the Rem is when the request arrives:
 *
 * - neither Incremental nor dismissed: made Incremental, the session added, and
 *   (unless `dismiss: false`) dismissed at once. Its history then lives on the
 *   Dismissed powerup, so it never comes up in the queue;
 * - Incremental already: the session is added and the Rem stays as it is
 *   (the user is reading it; the client does not get to dismiss it);
 * - dismissed already: the session is added to its dismissed history.
 *
 * `key` makes a request idempotent: a Rem whose history already has an entry
 * with that `context.externalKey` is reported done without a second entry, so a
 * client may resend (or the user re-import) freely.
 *
 * PROTOCOL v4
 *   log-session      {requestId, items: [{remId, key, date, reviewTimeSeconds, dismiss?}]}
 *                    → log-session-ack {requestId, done: remId[], failed: remId[]}
 *                    — `date`: when the session ended (ms); `reviewTimeSeconds` > 0.
 */
export const SESSION_BRIDGE_KEYS = {
  log: 'ie-bridge.v1.log-session',
  ack: 'ie-bridge.v1.log-session-ack',
} as const;

/** A day: anything longer is a unit mix-up on the client's side, not a session. */
const MAX_SECONDS = 24 * 60 * 60;

interface SessionItem {
  remId: string;
  key: string;
  date: number;
  reviewTimeSeconds: number;
  dismiss: boolean;
}

function parseItem(item: any): SessionItem {
  const date = Number(item?.date);
  const seconds = Math.round(Number(item?.reviewTimeSeconds));
  if (
    typeof item?.remId !== 'string' ||
    typeof item?.key !== 'string' ||
    !item.key ||
    item.key.length > 200 ||
    !Number.isFinite(date) ||
    date <= 0 ||
    date > Date.now() + 60 * 60 * 1000 ||
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds > MAX_SECONDS
  ) {
    throw new Error('invalid item');
  }
  return { remId: item.remId, key: item.key, date, reviewTimeSeconds: seconds, dismiss: item.dismiss !== false };
}

async function historyOf(plugin: RNPlugin, rem: PluginRem): Promise<IncrementalRep[]> {
  if (await rem.hasPowerup(powerupCode)) return (await getIncrementalRemFromRem(plugin, rem))?.history ?? [];
  return (await getDismissedHistoryFromRem(plugin, rem))?.history ?? [];
}

/** Dismissal as the Dismiss button does it (review_jobs.ts, 'dismiss'), without a queue turn. */
async function dismiss(plugin: RNPlugin, rem: PluginRem) {
  const incRem = await getIncrementalRemFromRem(plugin, rem);
  if (!incRem) return;
  // The history goes to the Dismissed powerup BEFORE the Incremental one is
  // removed, which takes its slots with it.
  await transferToDismissed(plugin, rem, incRem.history || []);
  await addToIncrementalHistory(plugin, rem._id, { dismissed: true });
  await rem.removePowerup(powerupCode);
  await removeIncrementalRemCache(plugin, rem._id);
}

async function logSession(plugin: ReactRNPlugin, item: SessionItem): Promise<string> {
  const rem = await plugin.rem.findOne(item.remId);
  if (!rem) throw new Error('no such Rem');
  if ((await historyOf(plugin, rem)).some((entry) => entry.context?.externalKey === item.key)) return rem._id;

  const fresh = !(await rem.hasPowerup(powerupCode)) && !(await rem.hasPowerup(dismissedPowerupCode));
  if (fresh) {
    // skipInitialCascade: the Rem is Incremental for a moment only, and its
    // priority must not reach the cards below it (an exam's questions).
    // recordCreation: the dismissal below is what the Incremental history list
    // shows; a creation entry too would only race it on the same synced key.
    await initIncrementalRem(plugin, rem, { skipInitialCascade: true, recordCreation: item.dismiss ? false : undefined });
    if (!(await rem.hasPowerup(powerupCode))) throw new Error('could not make the Rem Incremental');
  }
  const result = await addExternalSessionRep(plugin, rem._id, {
    date: item.date,
    reviewTimeSeconds: item.reviewTimeSeconds,
    context: { externalKey: item.key },
  });
  if (!result.ok) throw new Error(result.error);
  if (fresh && item.dismiss) await dismiss(plugin, rem);
  return rem._id;
}

/** One request at a time: two for the same Rem would both find it fresh. */
let queue: Promise<unknown> = Promise.resolve();

export function registerExternalSessionBridge(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.StorageSessionChange, SESSION_BRIDGE_KEYS.log, async (raw: any) => {
    const msg = unwrap(raw);
    if (!firstTime('log-session', msg?.requestId)) return;
    queue = queue.then(async () => {
      const done: string[] = [];
      const failed: string[] = [];
      for (const raw of Array.isArray(msg!.items) ? msg!.items : []) {
        try {
          done.push(await logSession(plugin, parseItem(raw)));
        } catch (e) {
          console.error('[SessionBridge] log-session failed for', raw, e);
          failed.push(raw?.remId);
        }
      }
      await reply(plugin, SESSION_BRIDGE_KEYS.ack, { requestId: msg!.requestId, done, failed });
    });
  });
}
