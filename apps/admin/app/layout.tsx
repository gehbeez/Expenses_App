import { DEFAULT_LANGUAGE, directionOf } from '@expense-planner/ui';
import type { Metadata, Viewport } from 'next';
import { LanguageProvider } from '../src/language.tsx';
import { SessionProvider } from '../src/session.tsx';
import { Shell } from '../src/Shell.tsx';
import { THEME_CSS } from '../src/theme.ts';
import './globals.css';

export const metadata: Metadata = {
  title: 'Expense Planner admin',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={DEFAULT_LANGUAGE} dir={directionOf(DEFAULT_LANGUAGE)} suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: THEME_CSS }} />
      </head>
      <body>
        <LanguageProvider>
          <SessionProvider>
            <Shell>{children}</Shell>
          </SessionProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
