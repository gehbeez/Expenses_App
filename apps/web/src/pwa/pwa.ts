// EP-031 web app: service worker registration, the update notice and the install prompt. The
// worker is registered only in a production build: `next dev` serves changing files.

type Listener = () => void;

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** What S16 can offer: the browser's prompt, iOS instructions, or nothing (Firefox, D11). */
export type InstallState = 'available' | 'ios' | 'installed' | 'unavailable';

const listeners = new Set<Listener>();
let deferredPrompt: InstallPromptEvent | null = null;
let installedNow = false;
let waiting: ServiceWorker | null = null;
let started = false;

function notify(): void {
  for (const listener of [...listeners]) listener();
}

export function subscribePwa(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

export function installState(): InstallState {
  if (typeof window === 'undefined') return 'unavailable';
  if (installedNow || isStandalone()) return 'installed';
  if (deferredPrompt) return 'available';
  return isIosSafari() ? 'ios' : 'unavailable';
}

/** Shows the browser's install prompt (Chromium); never shown without the user asking. */
export async function promptInstall(): Promise<void> {
  const event = deferredPrompt;
  if (!event) return;
  deferredPrompt = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'accepted') installedNow = true;
  notify();
}

/** True while a new version waits for the user's "Reload". */
export function updateWaiting(): boolean {
  return waiting !== null;
}

/** Activates the waiting version; every tab reloads when it takes over (see startPwa). */
export function applyUpdate(): void {
  waiting?.postMessage('SKIP_WAITING');
}

function watch(registration: ServiceWorkerRegistration): void {
  const found = (worker: ServiceWorker | null) => {
    // The first install has no controller yet: nothing to update.
    if (!worker || !navigator.serviceWorker.controller) return;
    waiting = worker;
    notify();
  };
  found(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') found(worker);
    });
  });
}

/** Called once by the app shell. */
export function startPwa(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    // Kept for the S16 button: the browser's own mini prompt is not shown.
    event.preventDefault();
    deferredPrompt = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedNow = true;
    notify();
  });
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  let controlled = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A new version took over: reload so this tab never runs old code on newer data. The first
    // install also changes the controller, with nothing to reload.
    if (controlled) window.location.reload();
    controlled = true;
  });
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then(watch)
    .catch(() => {
      // No worker (private window, blocked storage): the app still works while online.
    });
}
