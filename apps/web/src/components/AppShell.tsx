'use client';

import { TABS, type IconName, type TabId, type TabInfo } from '@expense-planner/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { APP_ROUTES } from '../routes.ts';
import { UpdateNotice } from '../pwa/UpdateNotice.tsx';
import { Icon } from './Icon.tsx';

/** Each tab's icon (ADR-040); the text label always shows beside it. */
const TAB_ICONS: Record<TabId, IconName> = {
  home: 'home',
  budget: 'budgets',
  add: 'add',
  wallets: 'wallets',
  more: 'more',
};

function isActive(tab: TabInfo, pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  return tab.path === '/' ? path === '/' : path === tab.path || path.startsWith(`${tab.path}/`);
}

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
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <nav className="nav" aria-label={t('nav.main')}>
        <p className="nav-brand">{t('app.name')}</p>
        <ul className="nav-list">
          {TABS.map((tab) => (
            <li key={tab.id} className={tab.primary ? 'nav-item nav-item-primary' : 'nav-item'}>
              <Link
                href={tab.path}
                className="nav-link"
                data-tab={tab.id}
                aria-current={isActive(tab, pathname) ? 'page' : undefined}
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
                <span>{t(tab.labelKey)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" className="main" tabIndex={-1}>
        <UpdateNotice />
        {children}
      </main>
    </div>
  );
}
