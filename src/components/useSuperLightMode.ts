/**
 * Whether this run is in Super Light Mode (lib/super_light.ts), for React components.
 *
 * The mode never changes during a run, so it is read once per widget frame and
 * shared by every component in it. False until known, which is the full display:
 * a component must not hide anything on the strength of "not known yet".
 */
import { useEffect, useReducer } from 'react';
import { usePlugin } from '@remnote/plugin-sdk';
import { isSuperLightMode } from '../lib/super_light';

let known: boolean | undefined;
let started = false;
const waiting = new Set<() => void>();

/** True / false once known; undefined before that, for what must not mount on a guess. */
export function useSuperLightModeState(): boolean | undefined {
  useSuperLightMode();
  return known;
}

export function useSuperLightMode(): boolean {
  const plugin = usePlugin();
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (known !== undefined) return;
    waiting.add(rerender);
    if (!started) {
      started = true;
      void isSuperLightMode(plugin)
        .catch(() => false)
        .then((active) => {
          known = active;
          waiting.forEach((notify) => notify());
          waiting.clear();
        });
    }
    return () => {
      waiting.delete(rerender);
    };
  }, [plugin]);
  return known === true;
}
