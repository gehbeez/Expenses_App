// EP-021 (D8): when sync runs, for one open profile. Platform-neutral: the apps give it timers,
// foreground events and, on web, a lock so one tab syncs at a time. Runs outside React (ADR-015).
// Local-only use never gets here: nothing runs, and no request is made, without a link and a
// stored session (E6).
import { CloudFailure } from '@expense-planner/contracts';
import { cloudStatus, openCloudAccount, type CloudSessionStorage } from './account.ts';
import { ALL_ENTITIES } from './backup.ts';
import { autoResolveConflicts } from './conflicts.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { CloudAccountPort, SyncLocalStatus, SyncPause } from './ports.ts';

/** D8: every 5 minutes while the app is open. */
export const SYNC_INTERVAL_MS = 5 * 60 * 1000;
/** D8: a commit is followed by a sync this long after the last of a burst of commits. */
export const SYNC_AFTER_COMMIT_MS = 2_000;

/** Why the last sync did not finish. */
/** `suspended` (EP-023, D6): the auth server refuses the account's session; sync stops. */
export type SyncProblem = 'network' | 'notSignedIn' | 'suspended' | 'unknown';

export interface SyncView {
  /** Linked and signed in, so sync runs. */
  active: boolean;
  running: boolean;
  status: SyncLocalStatus | null;
  paused: SyncPause | null;
  problem: SyncProblem | null;
}

export interface SyncEnvironment {
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /** Milliseconds on the timers' clock. */
  now(): number;
  /** Wait after `failures` failed syncs in a row (packages/sync `backoffDelay`). */
  backoff(failures: number): number;
  /**
   * Runs `work` unless another tab holds the profile's sync lock (web: Web Locks). Returns
   * false when it did not run. Absent: there is one app instance (mobile).
   */
  exclusive?(name: string, work: () => Promise<void>): Promise<boolean>;
}

export interface SignedInAccount {
  account: CloudAccountPort;
  storage: CloudSessionStorage;
}

export type SyncTrigger = 'open' | 'foreground' | 'commit' | 'now';

const IDLE: SyncView = {
  active: false,
  running: false,
  status: null,
  paused: null,
  problem: null,
};

/**
 * Runs sync on app open, return to the foreground, 2 s after commits, every 5 minutes, and on
 * Sync now (D8), one run at a time. Failures back off (5 s, 30 s, 2 min, 5 min); offline,
 * nothing fails and changes wait. A run that pulls rows refreshes every screen.
 */
export class SyncController {
  private view: SyncView = IDLE;
  private readonly listeners = new Set<() => void>();
  private account: Promise<SignedInAccount | null> | null = null;
  private timer: unknown = null;
  private dueAt = Infinity;
  private failures = 0;
  private running: Promise<void> | null = null;
  private again = false;
  private emitting = false;
  private stopped = true;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly deps: AppDeps,
    private readonly active: OpenProfile,
    private readonly env: SyncEnvironment,
  ) {}

  /** Current state, for `useSyncExternalStore`. */
  getView = (): SyncView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.unsubscribe = this.deps.events.subscribe(() => {
      if (!this.emitting) this.trigger('commit');
    });
    this.trigger('open');
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.clear();
  }

  /**
   * Uses this signed-in account from now on (S17 after sign-in), so the app holds one auth
   * client per profile, and syncs.
   */
  useAccount(signedIn: SignedInAccount): void {
    this.account = Promise.resolve(signedIn);
    this.failures = 0;
    this.trigger('now');
  }

  /**
   * The account, created from the stored session the first time (E6) and then shared with S17;
   * null when no session is stored.
   */
  async signedInAccount(): Promise<SignedInAccount | null> {
    this.account ??= (async () => {
      const { signedIn } = await cloudStatus(this.active);
      if (!signedIn) return null;
      return openCloudAccount(this.deps, this.active);
    })().catch(() => null);
    const account = await this.account;
    if (account === null) this.account = null;
    return account;
  }

  /** After sign-out or Delete cloud data: no account until the next sign-in. */
  forgetAccount(): void {
    this.account = null;
    this.clear();
    void this.refresh({ problem: null });
  }

  trigger(reason: SyncTrigger): void {
    if (this.stopped) return;
    if (reason === 'now') {
      this.failures = 0;
      this.schedule(0, true);
    } else if (reason === 'commit') {
      // A burst of commits gives one sync; a back-off is not cut short.
      this.schedule(SYNC_AFTER_COMMIT_MS, this.failures === 0);
    } else if (this.failures === 0) {
      // Open or foreground: now, unless a back-off timer is already waiting.
      this.schedule(0, false);
    }
  }

  /** Runs `ms` from now. `replace`: also when a run is already due sooner (debounce). */
  private schedule(ms: number, replace: boolean): void {
    const at = this.env.now() + Math.max(ms, 0);
    if (!replace && at >= this.dueAt) return;
    this.clear();
    this.dueAt = at;
    this.timer = this.env.setTimer(
      () => {
        this.timer = null;
        this.dueAt = Infinity;
        this.run();
      },
      Math.max(ms, 0),
    );
  }

  private clear(): void {
    if (this.timer !== null) this.env.clearTimer(this.timer);
    this.timer = null;
    this.dueAt = Infinity;
  }

  private run(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.once().finally(() => {
      this.running = null;
      if (this.again && !this.stopped) {
        this.again = false;
        this.schedule(0, true);
      }
    });
  }

  /** Resolves when the current run, if any, has finished (tests). */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  private async once(): Promise<void> {
    try {
      await this.attempt();
    } catch {
      // Reading the local link failed (the profile is closing): the next trigger tries again.
    }
  }

  private async attempt(): Promise<void> {
    const { link } = await cloudStatus(this.active);
    const account = link === null ? null : (await this.signedInAccount())?.account;
    if (link === null || !account) {
      await this.refresh({ active: false, running: false, problem: null });
      return;
    }
    this.set({ active: true, running: true });
    let next = SYNC_INTERVAL_MS;
    let problem: SyncProblem | null = null;
    let pulled = 0;
    const reviewBefore = this.view.status?.needsReview ?? 0;
    try {
      const work = async () => {
        const outcome = await this.active.session.sync.run(account);
        if (outcome.status === 'synced') pulled = outcome.pulled;
        // EP-022, D5 and D6: what needs no question is merged now; its change syncs next.
        // A merge that fails leaves the change for review; sync itself has succeeded.
        if (outcome.status === 'synced') {
          this.emitting = true;
          const merged = await autoResolveConflicts(this.deps, this.active)
            .catch(() => 0)
            .finally(() => {
              this.emitting = false;
            });
          if (merged > 0) this.trigger('commit');
        }
      };
      const name = `expense-planner.sync.${this.active.session.profileId}`;
      if (this.env.exclusive) await this.env.exclusive(name, work);
      else await work();
      this.failures = 0;
    } catch (error) {
      if (
        error instanceof CloudFailure &&
        (error.problem === 'notSignedIn' || error.problem === 'suspended')
      ) {
        problem = error.problem;
        this.account = null;
        next = Infinity;
      } else {
        problem =
          error instanceof CloudFailure && error.problem !== 'network' ? 'unknown' : 'network';
        this.failures += 1;
        next = this.env.backoff(this.failures);
      }
    }
    await this.refresh({ running: false, problem });
    // A change set aside without a pull (D8) changes what screens show too.
    if (pulled > 0 || (this.view.status?.needsReview ?? 0) !== reviewBefore) {
      this.emitting = true;
      try {
        this.deps.events.emit(ALL_ENTITIES);
      } finally {
        this.emitting = false;
      }
    }
    if (!this.stopped && next !== Infinity) this.schedule(next, true);
  }

  private async refresh(change: Partial<SyncView>): Promise<void> {
    let status: SyncLocalStatus | null = this.view.status;
    try {
      status = await this.active.session.sync.status();
    } catch {
      // Keep the last status; the next run reads it again.
    }
    this.set({ ...change, status, paused: status?.paused ?? null });
  }

  private set(change: Partial<SyncView>): void {
    this.view = { ...this.view, ...change };
    for (const listener of [...this.listeners]) listener();
  }
}
