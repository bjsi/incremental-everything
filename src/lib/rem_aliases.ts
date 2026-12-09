/**
 * A Rem's aliases WITH their ids.
 *
 * Since RemNote's storage overhaul an alias is not a Rem: it is stored on its owner
 * as `al: [{aliasId, alias}]`, and `plugin.rem.findOne(aliasId)` finds nothing. An
 * alias reference (`{i:'q', _id, aliasId}`) cannot be read or written without that id.
 *
 * RemNote 1.30.12 (Dec 2026) fixed the bridge: `getAliases` and
 * `getOrCreateAliasWithText` answer `{_id: aliasId, aliasId, text}`, so the SDK's
 * Rem wrapper keeps the id in `_id` (a Rem-shaped object whose `_id` is NOT a Rem id).
 * Older clients answered `{aliasId, text}` and the SDK (0.0.46) dropped the id. So the
 * public SDK call comes first, and only when its answer has no id do these helpers
 * make the same bridge call through the Rem object's own `call` (SDK internals),
 * which returns the answer unwrapped. Drop that fallback once no supported client is
 * older than 1.30.12. See findings/REM_REFERENCES_AND_MERGE.md and
 * findings/support-reports/solved/REMNOTE_SUPPORT_REPORT_sdk_aliases_drop_alias_id.md.
 */
import type { PluginRem, RichTextInterface, RNPlugin } from '@remnote/plugin-sdk';

export interface RemAlias {
  aliasId: string;
  text: RichTextInterface;
}

/** The raw bridge answer, not wrapped by the SDK. Undefined when the call is unavailable. */
async function rawCall(rem: PluginRem | undefined, name: string, args?: object): Promise<unknown> {
  const call = (rem as any)?.call;
  if (typeof call !== 'function') return undefined;
  try {
    return await call.call(rem, name, args);
  } catch {
    return undefined;
  }
}

const asAlias = (a: any): RemAlias | undefined => {
  const aliasId = a?.aliasId ?? a?._id;
  return typeof aliasId === 'string' && aliasId && Array.isArray(a?.text)
    ? { aliasId, text: a.text }
    : undefined;
};

/** A Rem's aliases with their ids; an alias with no recoverable id is left out. */
export async function aliasesWithIds(rem: PluginRem | undefined): Promise<RemAlias[]> {
  if (!rem) return [];
  // A client (or a test's stand-in Rem) without the SDK call, or one that failed: the bridge call below.
  const sdk: any[] | undefined =
    typeof (rem as any).getAliases === 'function' ? await rem.getAliases().catch(() => undefined) : undefined;
  const sdkAliases = (sdk ?? []).map(asAlias).filter((a): a is RemAlias => !!a);
  if (sdk && sdkAliases.length === sdk.length) return sdkAliases; // 1.30.12+: every id came through
  // Older client: the SDK dropped the ids. Ask the bridge directly.
  const raw = await rawCall(rem, 'getAliases');
  return Array.isArray(raw) ? raw.map(asAlias).filter((a): a is RemAlias => !!a) : sdkAliases;
}

/**
 * The text of the alias `aliasId` of `owner` (the Rem a reference's `_id` points at),
 * or undefined when it no longer exists.
 */
export async function aliasTextOf(
  plugin: RNPlugin,
  owner: PluginRem | undefined,
  aliasId: string
): Promise<RichTextInterface | undefined> {
  const stored = (await aliasesWithIds(owner)).find((a) => a.aliasId === aliasId)?.text;
  if (stored?.length) return stored;
  const aliasRem = await plugin.rem.findOne(aliasId).catch(() => undefined);
  return aliasRem?.text?.length ? aliasRem.text : undefined;
}

/**
 * The id of the alias of `owner` with this text, created when missing ("if an
 * equivalent alias already exists, that alias will be returned"). Pass the alias's own
 * rich text so the lookup matches instead of creating a near-duplicate.
 */
export async function aliasIdForText(
  owner: PluginRem | undefined,
  aliasText: RichTextInterface
): Promise<string | undefined> {
  if (!owner) return undefined;
  const wrapped: any = await owner.getOrCreateAliasWithText(aliasText).catch(() => undefined);
  const fromSdk = asAlias(wrapped)?.aliasId;
  if (fromSdk) return fromSdk;
  // Older client, or no alias for this text (1.30.12 answers nothing for the Rem's
  // own name). The second call finds the alias the first one made, creating nothing.
  const raw = await rawCall(owner, 'getOrCreateAliasWithText', { aliasText });
  return asAlias(raw)?.aliasId;
}
