import { DEFAULT_LANGUAGE, directionOf } from '@expense-planner/ui';
import type { Viewport } from 'next';
import { AppGate } from '../src/app-state/AppGate.tsx';
import { AppProvider } from '../src/app-state/AppProvider.tsx';
import { PRELOAD_DIRECTION_SCRIPT } from '../src/services/webServices.ts';
import { THEME_CSS } from '../src/theme.ts';
import './globals.css';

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
        {/* EP-031: installable web app. */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="theme-color" content="#0E6A62" />
      </head>
      <body>
        <AppProvider>
          <AppGate>{children}</AppGate>
        </AppProvider>
      </body>
    </html>
  );
}
