import { renderWidget, usePlugin, useTrackerPlugin } from '@remnote/plugin-sdk';
import { withHoverTips } from '../components/HoverTipLayer';
import React, { CSSProperties, useEffect, useMemo, useState } from 'react';
import {
  aiHelperPairingTokenId,
  SpeedCalibrationPeriod,
  speedCalibrationMarginSecondsId,
  speedCalibrationPeriodId,
  speedColorModeId,
  superLightModeOnPhonesId,
} from '../lib/consts';
import {
  CALIBRATION_PERIOD_LABELS,
  SpeedCalibration,
  cpmToSecondsPerCard,
  ensureSpeedCalibration,
  thresholdsFromCalibration,
} from '../lib/speed_color';
import {
  IE_DOCS_BASE_URL,
  IE_SETTINGS_DEFAULTS,
  IE_SETTINGS_SCHEMA,
  IE_SETTING_GROUPS,
  IE_SETTING_IDS_BY_GROUP,
  IESettingId,
  IESettings,
  SettingGroupId,
  SettingSpec,
  getIESetting,
  setIESetting,
  isSettingVisible,
  hiddenDependentsOf,
  REQUIREMENT_NOTES,
  requirementMet,
  SettingEnvironment,
  SettingRequirement,
} from '../lib/settings';
import { getCorpusStatus } from '../lib/corpus';
import {
  SuperLightDeviceOverride,
  SuperLightStatus,
  decideSuperLightForDevice,
  describeSuperLightStatus,
  getSuperLightDeviceOverride,
  getSuperLightStatus,
  normalizeDeviceOverride,
  setSuperLightDeviceOverride,
} from '../lib/super_light';

/**
 * The IE Settings popup: every setting the plugin owns, grouped and layered,
 * because RemNote's own panel renders three dozen entries as one flat list.
 *
 * Since v1.0.45 this is the ONLY place any of them can be edited — the five
 * performance/integration switches that used to stay behind in RemNote's panel
 * moved into the same store as the rest, so nothing here is read-only any more.
 */

const openDocs = (path: string) => {
  const url = `${IE_DOCS_BASE_URL}${path}`;
  const opened = window.open(url, '_blank');
  if (!opened || opened.closed) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => document.body.removeChild(link), 100);
  }
};

const isDefault = (id: IESettingId, value: unknown) =>
  JSON.stringify(value) === JSON.stringify(IE_SETTINGS_DEFAULTS[id]);

/**
 * How to tell the user to reveal the settings this one gates. A switch can gate
 * in either direction — some settings show only while it is off, others only
 * while it is on — so the phrase follows the required value.
 */
function requirementPhrase(spec: SettingSpec, requires: unknown): string {
  if (spec.kind === 'boolean') {
    return `Turn this ${requires ? 'on' : 'off'} to configure`;
  }
  if (spec.kind === 'dropdown') {
    const label = spec.options.find((o) => o.value === requires)?.label ?? String(requires);
    return `Set this to “${label}” to configure`;
  }
  return `Set this to ${JSON.stringify(requires)} to configure`;
}

function HelpLink({ path, label }: { path: string; label: string }) {
  return (
    <button
      onClick={() => openDocs(path)}
      title={`Open the documentation: ${label}`}
      aria-label={`Open the documentation: ${label}`}
      style={{
        width: 18,
        height: 18,
        borderRadius: '50%',
        border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
        background: 'transparent',
        color: 'var(--rn-clr-content-secondary, #64748b)',
        fontSize: 11,
        fontWeight: 700,
        lineHeight: '16px',
        cursor: 'pointer',
        flexShrink: 0,
        padding: 0,
      }}
    >
      ?
    </button>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: 'neutral' | 'warn' }) {
  return (
    <span
      style={{
        fontSize: 10,
        fontWeight: 600,
        padding: '1px 6px',
        borderRadius: 4,
        whiteSpace: 'nowrap',
        color: tone === 'warn' ? '#b45309' : 'var(--rn-clr-content-tertiary, #94a3b8)',
        backgroundColor:
          tone === 'warn' ? 'rgba(245, 158, 11, 0.14)' : 'var(--rn-clr-background-tertiary, #f1f5f9)',
      }}
    >
      {children}
    </span>
  );
}

interface RowProps {
  id: IESettingId;
  spec: SettingSpec;
  value: unknown;
  onChange: (value: unknown) => void;
  /** Settings hidden because they depend on this one, grouped by required value. */
  hiddenDependents: Array<{ requires: unknown; ids: IESettingId[] }>;
}

function SettingRow({ id, spec, value, onChange, hiddenDependents }: RowProps) {
  // Text and number inputs keep a local draft so that typing is not fought by
  // the reactive value coming back from storage; committed on blur / Enter.
  const [draft, setDraft] = useState<string | null>(null);

  const inputStyle: CSSProperties = {
    fontSize: 12,
    padding: '4px 8px',
    border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
    borderRadius: 6,
    backgroundColor: 'var(--rn-clr-background-primary, #fff)',
    color: 'var(--rn-clr-content-primary, #0f172a)',
  };

  const commitNumber = (raw: string) => {
    setDraft(null);
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const spec2 = spec as Extract<SettingSpec, { kind: 'number' }>;
    let v = spec2.integer ? Math.round(n) : n;
    if (spec2.min !== undefined) v = Math.max(spec2.min, v);
    if (spec2.max !== undefined) v = Math.min(spec2.max, v);
    onChange(v);
  };

  const control = () => {
    switch (spec.kind) {
      case 'boolean':
        return (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={!!value}
              onChange={(e) => onChange(e.target.checked)}
              style={{ width: 15, height: 15, cursor: 'pointer' }}
            />
            <span style={{ fontSize: 12, color: 'var(--rn-clr-content-secondary, #475569)' }}>
              {value ? spec.onLabel ?? 'On' : spec.offLabel ?? 'Off'}
            </span>
          </label>
        );
      case 'number':
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="number"
              value={draft ?? String(value ?? '')}
              min={spec.min}
              max={spec.max}
              // Fractional settings (speed thresholds, the interval multiplier)
              // would otherwise inherit step=1 and read as invalid at 1.5.
              step={spec.integer ? 1 : 'any'}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={(e) => commitNumber(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitNumber((e.target as HTMLInputElement).value);
              }}
              style={{ ...inputStyle, width: 92 }}
            />
            {spec.unit && (
              <span style={{ fontSize: 11, color: 'var(--rn-clr-content-tertiary, #94a3b8)' }}>{spec.unit}</span>
            )}
          </div>
        );
      case 'string':
        return (
          <input
            type="text"
            value={draft ?? String(value ?? '')}
            placeholder={spec.placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => {
              setDraft(null);
              onChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            style={{ ...inputStyle, width: spec.wide ? '100%' : 220, fontFamily: spec.wide ? 'monospace' : undefined }}
          />
        );
      case 'dropdown':
        return (
          <select
            value={String(value ?? '')}
            onChange={(e) => onChange(e.target.value)}
            style={{ ...inputStyle, minWidth: 220, cursor: 'pointer' }}
          >
            {spec.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
    }
  };

  const modified = !isDefault(id, value);

  return (
    <div
      style={{
        padding: '12px 0',
        borderBottom: '1px solid var(--rn-clr-background-tertiary, #f1f5f9)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{spec.title}</span>
        {spec.helpPath && <HelpLink path={spec.helpPath} label={spec.title} />}
        {spec.reloadRequired && <Badge tone="neutral">needs reload</Badge>}
        {spec.perKnowledgeBase && <Badge tone="neutral">this knowledge base</Badge>}
        {modified && <Badge tone="neutral">modified</Badge>}
      </div>

      {spec.warning && (
        <div
          style={{
            fontSize: 12,
            lineHeight: 1.5,
            padding: '8px 10px',
            borderRadius: 6,
            border: '1px solid rgba(245, 158, 11, 0.45)',
            backgroundColor: 'rgba(245, 158, 11, 0.10)',
            color: 'var(--rn-clr-content-primary, #0f172a)',
          }}
        >
          <strong>⚠️ </strong>
          {spec.warning}
        </div>
      )}

      {spec.description.split('\n\n').map((para, i) => (
        <div
          key={i}
          style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--rn-clr-content-secondary, #475569)' }}
        >
          {para}
        </div>
      ))}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {control()}
        {modified && (
          <button
            onClick={() => onChange(IE_SETTINGS_DEFAULTS[id])}
            style={{
              fontSize: 11,
              padding: '2px 8px',
              borderRadius: 5,
              border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
              backgroundColor: 'transparent',
              color: 'var(--rn-clr-content-secondary, #475569)',
              cursor: 'pointer',
            }}
            title={`Reset to ${JSON.stringify(IE_SETTINGS_DEFAULTS[id])}`}
          >
            Reset
          </button>
        )}
      </div>

      {hiddenDependents.map((dep) => (
        <div
          key={JSON.stringify(dep.requires)}
          style={{ fontSize: 11, fontStyle: 'italic', color: 'var(--rn-clr-content-tertiary, #94a3b8)' }}
        >
          {requirementPhrase(spec, dep.requires)}{' '}
          {dep.ids.map((depId) => IE_SETTINGS_SCHEMA[depId].title).join(' and ')}.
        </div>
      ))}
    </div>
  );
}

/**
 * Super Light Mode for THIS device (lib/super_light.ts), under the Performance
 * setting it belongs to. Stored locally, so it is not a row of the synced schema:
 * "Always" tries the mode on a computer, "Never" keeps one phone out of it.
 */
function SuperLightDeviceRow({ settingOn }: { settingOn: boolean }) {
  const plugin = usePlugin();
  const [running, setRunning] = useState<SuperLightStatus | null>(null);
  const [override, setOverride] = useState<SuperLightDeviceOverride>('auto');

  useEffect(() => {
    let cancelled = false;
    void Promise.all([getSuperLightStatus(plugin), getSuperLightDeviceOverride(plugin)]).then(
      ([status, stored]) => {
        if (cancelled) return;
        setRunning(status);
        setOverride(stored);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [plugin]);

  if (!running) return null;
  const next = decideSuperLightForDevice(running, settingOn, override);
  const small: CSSProperties = { fontSize: 12, lineHeight: 1.55, color: 'var(--rn-clr-content-secondary, #475569)' };

  return (
    <div
      style={{
        padding: '12px 0',
        borderBottom: '1px solid var(--rn-clr-background-tertiary, #f1f5f9)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Super Light Mode on This Device</span>
        <Badge tone="neutral">needs reload</Badge>
        <Badge tone="neutral">this device</Badge>
        {override !== 'auto' && <Badge tone="neutral">modified</Badge>}
      </div>
      <div style={small}>
        Auto follows the setting above: on when it is on and this device is a phone. Always turns the
        mode on here whatever the device, which is how to try it on a computer. Never keeps this device
        out of it.
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <select
          value={override}
          onChange={(e) => {
            const value = normalizeDeviceOverride(e.target.value);
            setOverride(value);
            void setSuperLightDeviceOverride(plugin, value);
          }}
          style={{
            fontSize: 12,
            padding: '4px 8px',
            borderRadius: 6,
            border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
            backgroundColor: 'var(--rn-clr-background-primary, #fff)',
            color: 'var(--rn-clr-content-primary, #0f172a)',
            minWidth: 220,
            cursor: 'pointer',
          }}
        >
          <option value="auto">Auto (phones only)</option>
          <option value="always">Always on this device</option>
          <option value="never">Never on this device</option>
        </select>
      </div>
      <div style={small}>
        <strong>Now:</strong> {describeSuperLightStatus(running)} Detected: {running.os},{' '}
        {running.phone ? 'a phone' : 'not a phone'}.
      </div>
      {next.active !== running.active && (
        <div style={{ ...small, color: '#b45309' }}>
          <strong>After a reload:</strong> {describeSuperLightStatus(next)} Reload RemNote for it to take
          effect.
        </div>
      )}
    </div>
  );
}

/**
 * The measured average behind calibrated speed colours, shown under the Queue
 * Dashboard group — the margin above is expressed in seconds per card, and is
 * meaningless without knowing what it is a margin *around*.
 *
 * Measuring walks every card's repetition history, so this reuses the same
 * cached result the dashboard does; it only ever recomputes when that cache
 * cannot answer, or when the user asks for it.
 */
function SpeedCalibrationReadout({
  period,
  marginSeconds,
}: {
  period: SpeedCalibrationPeriod;
  marginSeconds: number;
}) {
  const plugin = usePlugin();
  const [cal, setCal] = useState<SpeedCalibration | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    ensureSpeedCalibration(plugin, period).then((c) => {
      if (cancelled) return;
      setCal(c);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [plugin, period]);

  const recalibrate = async () => {
    setLoading(true);
    const c = await ensureSpeedCalibration(plugin, period, true);
    setCal(c);
    setLoading(false);
  };

  const box: CSSProperties = {
    marginTop: 10,
    padding: '10px 12px',
    borderRadius: 8,
    fontSize: 12,
    lineHeight: 1.6,
    border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
    backgroundColor: 'var(--rn-clr-background-secondary, #f8fafc)',
    color: 'var(--rn-clr-content-secondary, #475569)',
  };
  const strong: CSSProperties = { fontWeight: 700, color: 'var(--rn-clr-content-primary, #0f172a)' };
  const windowLabel = CALIBRATION_PERIOD_LABELS[period];

  if (loading) {
    return <div style={box}>Measuring your average speed over {windowLabel}…</div>;
  }
  if (!cal || cal.sampleCount === 0) {
    return (
      <div style={box}>
        No flashcard repetitions found in {windowLabel}, so the fixed limits (1.5 / 4 cpm) are
        used until there are. Try a longer calibration period.
      </div>
    );
  }

  const avgSeconds = cal.avgSeconds;
  const avgCpm = avgSeconds > 0 ? 60 / avgSeconds : 0;
  const t = thresholdsFromCalibration(cal, marginSeconds);

  return (
    <div style={box}>
      <div>
        Your average over {windowLabel}: <span style={strong}>{avgCpm.toFixed(1)} cpm</span> ·{' '}
        <span style={strong}>{avgSeconds.toFixed(1)} s/card</span>{' '}
        <span style={{ color: 'var(--rn-clr-content-tertiary, #94a3b8)' }}>
          ({cal.sampleCount.toLocaleString()} repetitions, measured{' '}
          {new Date(cal.computedAt).toLocaleDateString()})
        </span>
      </div>
      <div style={{ marginTop: 4 }}>
        With a {marginSeconds} s margin: green at{' '}
        <span style={{ color: 'hsl(120, 90%, 35%)', fontWeight: 700 }}>
          {t.greenCpm.toFixed(1)} cpm / {cpmToSecondsPerCard(t.greenCpm).toFixed(1)} s/card
        </span>{' '}
        or faster, red at{' '}
        <span style={{ color: 'hsl(0, 90%, 35%)', fontWeight: 700 }}>
          {t.redCpm.toFixed(1)} cpm / {cpmToSecondsPerCard(t.redCpm).toFixed(1)} s/card
        </span>{' '}
        or slower.
      </div>
      <button
        onClick={recalibrate}
        style={{
          marginTop: 6,
          fontSize: 11,
          padding: '3px 9px',
          borderRadius: 6,
          cursor: 'pointer',
          border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
          backgroundColor: 'var(--rn-clr-background-primary, #fff)',
          color: 'var(--rn-clr-content-secondary, #475569)',
        }}
        title="Re-measure now from your card history"
      >
        Recalibrate
      </button>
    </div>
  );
}

export function IESettingsWidget() {
  const plugin = usePlugin();
  const [activeGroup, setActiveGroup] = useState<SettingGroupId>('flashcardPriority');
  const [search, setSearch] = useState('');

  const allIds = useMemo(() => Object.keys(IE_SETTINGS_SCHEMA) as IESettingId[], []);

  // One tracker for the whole set: re-runs when the synced blob changes, so the
  // popup reflects an edit made from anywhere (another pane, another device).
  const values = useTrackerPlugin(async (rp) => {
    const entries = await Promise.all(allIds.map(async (id) => [id, await getIESetting(rp, id)] as const));
    return Object.fromEntries(entries) as unknown as IESettings;
  }, [allIds]);

  // What this computer offers, for settings that `requires` it: asked once the helper is
  // paired (and again when the token changes), from the shared provider status.
  const token = values ? String(values[aiHelperPairingTokenId] ?? '').trim() : '';
  const [env, setEnv] = useState<SettingEnvironment>({});
  useEffect(() => {
    let live = true;
    setEnv({});
    if (!token) return;
    getCorpusStatus(plugin, { force: true })
      .then((status) => live && setEnv({ corpusSearch: status.available && status.capabilities.includes('semantic-search') }))
      .catch(() => live && setEnv({ corpusSearch: false }));
    return () => {
      live = false;
    };
  }, [token]);

  const query = search.trim().toLowerCase();
  // A setting whose parent switch is off is hidden everywhere, search included:
  // configuring a scheduler you have turned off is exactly the noise the popup
  // exists to remove. So is one whose helper or provider is not there.
  const visible = (id: IESettingId) => isSettingVisible(id, values, env);
  /** A group's settings hidden by what they require, with the note that says what is missing. */
  const blockedIn = (ids: IESettingId[]) => {
    const out = new Map<SettingRequirement, string[]>();
    for (const id of ids) {
      const need = IE_SETTINGS_SCHEMA[id].requires;
      if (!need || requirementMet(id, values, env)) continue;
      out.set(need, [...(out.get(need) ?? []), IE_SETTINGS_SCHEMA[id].title]);
    }
    return [...out.entries()];
  };
  const matches = (id: IESettingId) => {
    if (!visible(id)) return false;
    if (!query) return true;
    const spec = IE_SETTINGS_SCHEMA[id];
    return (
      spec.title.toLowerCase().includes(query) ||
      spec.description.toLowerCase().includes(query) ||
      id.toLowerCase().includes(query)
    );
  };

  const modifiedCount = values
    ? allIds.filter((id) => !isDefault(id, values[id])).length
    : 0;

  const onChange = async (id: IESettingId, value: unknown) => {
    await setIESetting(plugin, id, value as never);
  };

  const visibleGroups = IE_SETTING_IDS_BY_GROUP.filter((g) => g.ids.some(matches));
  const shownGroups = query ? visibleGroups : visibleGroups.filter((g) => g.group === activeGroup);

  const navBtn = (active: boolean): CSSProperties => ({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    textAlign: 'left',
    fontSize: 12,
    fontWeight: active ? 600 : 400,
    padding: '7px 10px',
    borderRadius: 6,
    border: 'none',
    cursor: 'pointer',
    color: active ? 'var(--rn-clr-content-primary, #0f172a)' : 'var(--rn-clr-content-secondary, #475569)',
    backgroundColor: active ? 'var(--rn-clr-background-tertiary, #f1f5f9)' : 'transparent',
  });

  return (
    <div
      className="incremental-everything-element"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        boxSizing: 'border-box',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: 'var(--rn-clr-content-primary, #0f172a)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '12px 16px',
          borderBottom: '1px solid var(--rn-clr-background-tertiary, #f1f5f9)',
        }}
      >
        <span style={{ fontSize: 15, fontWeight: 700 }}>Incremental RemNote — Settings</span>
        <span style={{ fontSize: 11, color: 'var(--rn-clr-content-tertiary, #94a3b8)' }}>
          {modifiedCount} changed from default
        </span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search settings…"
          style={{
            marginLeft: 'auto',
            fontSize: 12,
            padding: '5px 10px',
            width: 220,
            border: '1px solid var(--rn-clr-border-primary, #cbd5e1)',
            borderRadius: 6,
            backgroundColor: 'var(--rn-clr-background-primary, #fff)',
            color: 'var(--rn-clr-content-primary, #0f172a)',
          }}
        />
      </div>

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {!query && (
          <div
            style={{
              width: 210,
              flexShrink: 0,
              padding: '10px 8px',
              borderRight: '1px solid var(--rn-clr-background-tertiary, #f1f5f9)',
              overflowY: 'auto',
            }}
          >
            {IE_SETTING_IDS_BY_GROUP.map(({ group, ids }) => (
              <button key={group} onClick={() => setActiveGroup(group)} style={navBtn(group === activeGroup)}>
                <span>{IE_SETTING_GROUPS[group].label}</span>
                <span style={{ fontSize: 10, color: 'var(--rn-clr-content-tertiary, #94a3b8)' }}>
                  {ids.filter(visible).length}
                </span>
              </button>
            ))}
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', padding: '10px 18px 24px' }}>
          {!values ? (
            <div style={{ fontSize: 12, color: 'var(--rn-clr-content-tertiary, #94a3b8)', padding: '20px 0' }}>
              Loading settings…
            </div>
          ) : shownGroups.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--rn-clr-content-tertiary, #94a3b8)', padding: '20px 0' }}>
              No settings match “{search}”.
            </div>
          ) : (
            shownGroups.map(({ group, ids }) => (
              <div key={group} style={{ marginBottom: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>{IE_SETTING_GROUPS[group].label}</span>
                  {IE_SETTING_GROUPS[group].helpPath && (
                    <HelpLink
                      path={IE_SETTING_GROUPS[group].helpPath!}
                      label={IE_SETTING_GROUPS[group].label}
                    />
                  )}
                </div>
                {IE_SETTING_GROUPS[group].blurb && (
                  <div
                    style={{
                      fontSize: 12,
                      lineHeight: 1.5,
                      color: 'var(--rn-clr-content-tertiary, #94a3b8)',
                      marginTop: 2,
                    }}
                  >
                    {IE_SETTING_GROUPS[group].blurb}
                  </div>
                )}
                {/* Applies to every setting in the group, so it sits above them
                    all rather than being repeated on each row. */}
                {IE_SETTING_GROUPS[group].warning && (
                  <div
                    style={{
                      fontSize: 12,
                      lineHeight: 1.5,
                      marginTop: 8,
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: '1px solid rgba(245, 158, 11, 0.45)',
                      backgroundColor: 'rgba(245, 158, 11, 0.10)',
                      color: 'var(--rn-clr-content-primary, #0f172a)',
                      whiteSpace: 'pre-line',
                    }}
                  >
                    <strong>⚠️ </strong>
                    {IE_SETTING_GROUPS[group].warning}
                    {IE_SETTING_GROUPS[group].warningLink && (
                      <>
                        {' '}
                        <button
                          onClick={() => openDocs(IE_SETTING_GROUPS[group].warningLink!.path)}
                          style={{
                            padding: 0,
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--rn-clr-content-accent, #2563eb)',
                            textDecoration: 'underline',
                            cursor: 'pointer',
                            font: 'inherit',
                          }}
                        >
                          {IE_SETTING_GROUPS[group].warningLink!.label}
                        </button>
                      </>
                    )}
                  </div>
                )}
                {ids.filter(matches).map((id) => (
                  <SettingRow
                    key={id}
                    id={id}
                    spec={IE_SETTINGS_SCHEMA[id]}
                    value={values[id]}
                    onChange={(v) => onChange(id, v)}
                    hiddenDependents={hiddenDependentsOf(id, values)}
                  />
                ))}
                {!query &&
                  blockedIn(ids).map(([need, titles]) => (
                    <div
                      key={need}
                      style={{ fontSize: 11, color: 'var(--rn-clr-content-tertiary, #94a3b8)', padding: '6px 0' }}
                    >
                      {need === 'corpusSearch' && token && env.corpusSearch === undefined
                        ? `Asking the corpus provider… (${titles.join(', ')})`
                        : `${titles.join(', ')}: ${titles.length === 1 ? 'appears' : 'appear'} ${REQUIREMENT_NOTES[need].replace(/^appear /, '')}.`}
                    </div>
                  ))}
                {group === 'performance' && !query && (
                  <SuperLightDeviceRow settingOn={!!values[superLightModeOnPhonesId]} />
                )}
                {group === 'queueDashboard' && values[speedColorModeId] === 'calibrated' && (
                  <SpeedCalibrationReadout
                    period={values[speedCalibrationPeriodId]}
                    marginSeconds={values[speedCalibrationMarginSecondsId]}
                  />
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

renderWidget(withHoverTips(IESettingsWidget));
