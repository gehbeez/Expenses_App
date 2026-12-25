'use client';
import Link from 'next/link';
import { useLanguage } from '../language.tsx';
import { SECTION_ROLES, SECTIONS, useSession } from '../session.tsx';

/** The sections the caller's roles allow. */
export function Home() {
  const { t } = useLanguage();
  const { state } = useSession();
  const roles = state.kind === 'ready' ? state.roles : [];
  return (
    <section aria-labelledby="home-title">
      <h1 id="home-title">{t('admin.title')}</h1>
      <p className="muted">{t('admin.home.body')}</p>
      <ul className="card links">
        {SECTIONS.filter((s) => roles.includes(SECTION_ROLES[s])).map((s) => (
          <li key={s}>
            <Link href={`/${s}/`}>{t(`admin.nav.${s}`)}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
