/**
 * Super Light Mode (lib/super_light.ts): a popup that covers the whole knowledge base
 * shows a short notice instead of opening.
 *
 * Those popups work from the IncRem and card-priority caches, which the mode does not
 * keep. Opened anyway they would list nothing, which reads as "there is nothing", or
 * start the knowledge-base-wide read the mode exists to avoid.
 *
 * The wrapped widget is not mounted until the mode is known, so none of its trackers
 * run on a phone.
 */
import React from 'react';
import { usePlugin } from '@remnote/plugin-sdk';
import { SUPER_LIGHT_UNAVAILABLE } from '../lib/super_light';
import { useSuperLightModeState } from './useSuperLightMode';

function SuperLightNotice({ feature }: { feature: string }) {
  const plugin = usePlugin();
  const boxRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    boxRef.current?.focus();
  }, []);
  const close = () => void plugin.widget.closePopup();
  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
          e.preventDefault();
          close();
        }
      }}
      style={{
        outline: 'none',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        color: 'var(--rn-clr-content-primary)',
        backgroundColor: 'var(--rn-clr-background-primary)',
        fontSize: '14px',
        lineHeight: 1.45,
      }}
    >
      <div style={{ fontWeight: 600 }}>🪶 {feature}</div>
      <div style={{ color: 'var(--rn-clr-content-secondary)' }}>{SUPER_LIGHT_UNAVAILABLE}</div>
      <div style={{ color: 'var(--rn-clr-content-tertiary)', fontSize: '12px' }}>
        The mode is set in Incremental RemNote Settings → Performance.
      </div>
      <button
        onClick={close}
        style={{
          alignSelf: 'flex-end',
          padding: '6px 16px',
          borderRadius: '6px',
          border: '1px solid var(--rn-clr-border-primary)',
          // The one action: shown selected, as Enter takes it.
          boxShadow: '0 0 0 2px var(--rn-clr-border-accent, #3b82f6)',
          backgroundColor: 'var(--rn-clr-background-secondary)',
          color: 'var(--rn-clr-content-primary)',
          cursor: 'pointer',
        }}
      >
        Close
      </button>
    </div>
  );
}

/** Wraps a knowledge-base-wide popup: the notice in Super Light Mode, else the widget. */
export function withSuperLightGuard(Widget: React.ComponentType, feature: string) {
  function SuperLightGuard() {
    const superLight = useSuperLightModeState();
    if (superLight === undefined) return null;
    return superLight ? <SuperLightNotice feature={feature} /> : <Widget />;
  }
  SuperLightGuard.displayName = `SuperLightGuard(${Widget.displayName || Widget.name || 'Widget'})`;
  return SuperLightGuard;
}
