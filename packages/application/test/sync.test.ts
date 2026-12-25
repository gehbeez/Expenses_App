// EP-021 (D8): when sync runs. The engine itself is tested in packages/sync.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudFailure, type CloudLink } from '@expense-planner/contracts';
import {
  ChangeEvents,
  SYNC_AFTER_COMMIT_MS,
  SYNC_INTERVAL_MS,
  SyncController,
  type AppDeps,
  type CloudAccountPort,
  type OpenProfile,
  type SyncRunOutcome,
} from '../src/index.ts';

const LINK: CloudLink = {
  userId: '00000000-0000-4000-8000-0000000000a1',
  email: 'a@example.test',
  profileId: '00000000-0000-4000-8000-000000000001',
  linkedAt: '2026-11-14T00:00:00.000Z',
  awaitingData: false,
};

function setup({ linked = true, session = true } = {}) {
  const events = new ChangeEvents();
  const emitted: string[][] = [];
  events.subscribe((e) => emitted.push([...e]));
  const runs: number[] = [];
  let next: () => Promise<SyncRunOutcome> = () => Promise.resolve({ status: 'synced', pulled: 0 });
  const opened = vi.fn(() => Promise.resolve({} as CloudAccountPort));
  const active = {
    profile: {},
    session: {
      profileId: LINK.profileId,
      cloud: {
        link: () => Promise.resolve(linked ? LINK : null),
        sessionItems: () => Promise.resolve(session ? { token: 'x' } : {}),
        setSessionItem: () => Promise.resolve(),
        setLink: () => Promise.resolve(),
      },
      sync: {
        status: () =>
          Promise.resolve({ paused: null, lastSyncedAt: null, waiting: 0, needsReview: 0 }),
        run: () => {
          runs.push(Date.now());
          return next();
        },
        conflicts: () => Promise.resolve([]),
      },
    },
  } as unknown as OpenProfile;
  const deps = { events, cloud: opened } as unknown as AppDeps;
  const controller = new SyncController(deps, active, {
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    backoff: (n) => [5_000, 30_000, 120_000, 300_000][Math.min(n, 4) - 1]!,
  });
  return {
    controller,
    events,
    emitted,
    runs,
    opened,
    fail: (error: Error) => {
      next = () => Promise.reject(error);
    },
    succeed: (pulled = 0) => {
      next = () => Promise.resolve({ status: 'synced', pulled });
    },
  };
}

/** Lets timers and the async run settle. */
async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('SyncController (D8)', () => {
  it('without a link or a session it runs nothing and opens no cloud client', async () => {
    for (const options of [{ linked: false }, { session: false }]) {
      const s = setup(options);
      s.controller.start();
      await advance(SYNC_INTERVAL_MS * 2);
      s.events.emit(['transactions']);
      await advance(SYNC_AFTER_COMMIT_MS);
      expect(s.runs).toEqual([]);
      expect(s.opened).not.toHaveBeenCalled();
      expect(s.controller.getView().active).toBe(false);
      s.controller.stop();
    }
  });

  it('syncs on open, then every 5 minutes', async () => {
    const s = setup();
    s.controller.start();
    await advance(0);
    expect(s.runs).toHaveLength(1);
    expect(s.opened).toHaveBeenCalledTimes(1);
    await advance(SYNC_INTERVAL_MS);
    expect(s.runs).toHaveLength(2);
    await advance(SYNC_INTERVAL_MS);
    expect(s.runs).toHaveLength(3);
    // One auth client for the profile.
    expect(s.opened).toHaveBeenCalledTimes(1);
    expect(s.controller.getView()).toMatchObject({ active: true, running: false, problem: null });
    s.controller.stop();
  });

  it('syncs 2 seconds after the last of a burst of commits', async () => {
    const s = setup();
    s.controller.start();
    await advance(0);
    for (let i = 0; i < 5; i++) {
      s.events.emit(['transactions']);
      await advance(500);
    }
    expect(s.runs).toHaveLength(1);
    await advance(SYNC_AFTER_COMMIT_MS);
    expect(s.runs).toHaveLength(2);
    s.controller.stop();
  });

  it('backs off after failures, 5 s, 30 s, 2 min, then 5 min, and Sync now runs at once', async () => {
    const s = setup();
    s.fail(new CloudFailure('network'));
    s.controller.start();
    await advance(0);
    for (const wait of [5_000, 30_000, 120_000, 300_000, 300_000]) {
      const before = s.runs.length;
      await advance(wait - 1);
      expect(s.runs).toHaveLength(before);
      await advance(1);
      expect(s.runs).toHaveLength(before + 1);
    }
    expect(s.controller.getView().problem).toBe('network');
    // Commits and foreground do not cut a back-off short; Sync now does.
    s.events.emit(['transactions']);
    s.controller.trigger('foreground');
    await advance(SYNC_AFTER_COMMIT_MS);
    const before = s.runs.length;
    expect(s.runs).toHaveLength(before);
    s.succeed();
    s.controller.trigger('now');
    await advance(0);
    expect(s.runs).toHaveLength(before + 1);
    expect(s.controller.getView().problem).toBeNull();
    s.controller.stop();
  });

  it('stops after the session ended, until the next sign-in', async () => {
    const s = setup();
    s.fail(new CloudFailure('notSignedIn'));
    s.controller.start();
    await advance(0);
    await advance(SYNC_INTERVAL_MS * 3);
    expect(s.runs).toHaveLength(1);
    expect(s.controller.getView().problem).toBe('notSignedIn');
    s.succeed();
    s.controller.useAccount({ account: {} as CloudAccountPort, storage: {} as never });
    await advance(0);
    expect(s.runs).toHaveLength(2);
    expect(s.controller.getView().problem).toBeNull();
    s.controller.stop();
  });

  it('EP-023 (D6): stops when the account is suspended, and says so, until the next sign-in', async () => {
    const s = setup();
    s.fail(new CloudFailure('suspended'));
    s.controller.start();
    await advance(0);
    await advance(SYNC_INTERVAL_MS * 3);
    expect(s.runs).toHaveLength(1);
    expect(s.controller.getView().problem).toBe('suspended');
    s.succeed();
    s.controller.useAccount({ account: {} as CloudAccountPort, storage: {} as never });
    await advance(0);
    expect(s.runs).toHaveLength(2);
    expect(s.controller.getView().problem).toBeNull();
    s.controller.stop();
  });

  it('refreshes every screen when rows were pulled, without syncing again for it', async () => {
    const s = setup();
    s.succeed(3);
    s.controller.start();
    await advance(0);
    expect(s.emitted).toHaveLength(1);
    expect(s.emitted[0]).toContain('transactions');
    await advance(SYNC_AFTER_COMMIT_MS);
    expect(s.runs).toHaveLength(1);
    s.controller.stop();
  });

  it('skips a run another tab holds the lock for', async () => {
    const s = setup();
    const controller = new SyncController(
      (s.controller as unknown as { deps: AppDeps }).deps,
      (s.controller as unknown as { active: OpenProfile }).active,
      {
        setTimer: (run, ms) => setTimeout(run, ms),
        clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
        now: () => Date.now(),
        backoff: () => 5_000,
        exclusive: () => Promise.resolve(false),
      },
    );
    controller.start();
    await advance(0);
    expect(s.runs).toEqual([]);
    expect(controller.getView().problem).toBeNull();
    controller.stop();
  });
});
