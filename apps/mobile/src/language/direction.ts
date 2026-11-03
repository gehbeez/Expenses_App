import { directionOf, planLanguageChange, type Language } from '@expense-planner/ui';
import { reloadAppAsync } from 'expo';
import { I18nManager } from 'react-native';

/** Applies a layout direction natively; it takes effect after the app restarts (ADR-013). */
export interface DirectionHost {
  isRTL(): boolean;
  setRTL(rtl: boolean): void;
  restart(reason: string): Promise<void>;
}

export const nativeDirectionHost: DirectionHost = {
  isRTL: () => I18nManager.isRTL,
  setRTL(rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
  },
  restart: (reason) => reloadAppAsync(reason),
};

/**
 * Startup check: when the saved language and the native direction disagree (first run, or
 * a reset), sets the direction and restarts. Returns true when a restart was started.
 */
export function ensureDirection(language: Language, host: DirectionHost): boolean {
  const rtl = directionOf(language) === 'rtl';
  if (host.isRTL() === rtl) return false;
  host.setRTL(rtl);
  void host.restart('language direction');
  return true;
}

export type LanguageSwitch = 'none' | 'cancelled' | 'applied' | 'restarting';

/**
 * ADR-013 on mobile: a change of direction is confirmed by the user, saved, then applied
 * by restarting. A change that keeps the direction is saved and applied in place.
 */
export async function switchLanguage(options: {
  current: Language;
  next: Language;
  host: DirectionHost;
  confirmRestart: () => Promise<boolean>;
  save: (language: Language) => Promise<void>;
}): Promise<LanguageSwitch> {
  const plan = planLanguageChange(options.current, options.next, 'native');
  if (plan === 'none') return 'none';
  if (plan === 'reload' && !(await options.confirmRestart())) return 'cancelled';
  await options.save(options.next);
  if (plan === 'apply') return 'applied';
  options.host.setRTL(directionOf(options.next) === 'rtl');
  await options.host.restart('language change');
  return 'restarting';
}
