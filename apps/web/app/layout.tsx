import { DEFAULT_LANGUAGE, directionOf, translate } from '@expense-planner/ui';
import type { Metadata, Viewport } from 'next';
import { AppShell } from '../src/components/AppShell.tsx';
import { LanguageProvider } from '../src/language/LanguageProvider.tsx';
import { PRELOAD_DIRECTION_SCRIPT } from '../src/language/webLanguageStore.ts';
import { THEME_CSS } from '../src/theme.ts';
import './globals.css';

export const metadata: Metadata = {
  title: translate(DEFAULT_LANGUAGE, 'app.name'),
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // The static HTML is English LTR (ADR-011); the preload script switches a saved Arabic
  // choice to RTL before first paint, hence suppressHydrationWarning on <html>.
  return (
    <html lang={DEFAULT_LANGUAGE} dir={directionOf(DEFAULT_LANGUAGE)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRELOAD_DIRECTION_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: THEME_CSS }} />
      </head>
      <body>
        <LanguageProvider>
          <AppShell>{children}</AppShell>
        </LanguageProvider>
      </body>
    </html>
  );
}
