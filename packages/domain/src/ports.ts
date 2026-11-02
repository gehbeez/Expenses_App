import type { UtcTimestamp, Uuid } from '@expense-planner/contracts';

// The domain never reads the clock or random sources itself, so its functions stay
// deterministic and run on Hermes (no crypto). Apps inject these (EP-003a report).

export interface Clock {
  now(): UtcTimestamp;
}

export interface IdGenerator {
  newId(): Uuid;
}
