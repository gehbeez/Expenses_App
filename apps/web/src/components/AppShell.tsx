'use client';

import { installLinkInterceptor } from '../navigation/screenParams.ts';
import { TABS, tabOfPath, type IconName, type TabId } from '@expense-planner/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { APP_ROUTES } from '../routes.ts';
import { UpdateNotice } from '../pwa/UpdateNotice.tsx';
import { Icon } from './Icon.tsx';
import { ToastProvider } from './Toast.tsx';

/** Each tab's icon (ADR-040); the text label always shows beside it. */
const TAB_ICONS: Record<TabId, IconName> = {
  home: 'home',
  transactions: 'transactions',
  add: 'add',
  budget: 'budgets',
  more: 'more',
};

/**
 * Bottom bar on narrow screens, sidebar at the inline start on wide screens (blueprint §18).
 * The layout switch is pure CSS (globals.css), so both layouts share one DOM order.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    for (const route of APP_ROUTES) router.prefetch(route);
  }, [router]);
  // EP-107 spike, option B only: links to a parameter screen move in two steps.
  useEffect(() => installLinkInterceptor(router), [router]);
  // The bottom bar's real height (it grows with large text) as --nav-block-size, so content
  // that stays above it, such as S04's Save bar, never slides under it (Phase 2D).
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = nav.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty('--nav-block-size', `${el.getBoundingClientRect().height}px`),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          // EP-107: the fragment holds the screen's parameters, so the skip link moves focus
          // without changing the address.
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {t('nav.skip')}
      </a>
      <nav ref={nav} className="nav" aria-label={t('nav.main')}>
        <p className="nav-brand">{t('app.name')}</p>
        <ul className="nav-list">
          {TABS.map((tab) => (
            <li key={tab.id} className={tab.primary ? 'nav-item nav-item-primary' : 'nav-item'}>
              <Link
                href={tab.path}
                className="nav-link"
                data-tab={tab.id}
                aria-current={tabOfPath(pathname) === tab.id ? 'page' : undefined}
                aria-label={tab.a11yLabelKey !== tab.labelKey ? t(tab.a11yLabelKey) : undefined}
              >
                {tab.primary ? (
                  <span className="nav-add-glyph" aria-hidden="true">
                    <Icon name="add" size={22} />
                  </span>
                ) : (
                  <span className="nav-icon" aria-hidden="true">
                    <Icon name={TAB_ICONS[tab.id]} size={20} />
                  </span>
                )}
                <span className="nav-label">{t(tab.labelKey)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <ToastProvider>
        <main id="main" className="main" tabIndex={-1}>
          <UpdateNotice />
          {children}
        </main>
      </ToastProvider>
    </div>
  );
}
