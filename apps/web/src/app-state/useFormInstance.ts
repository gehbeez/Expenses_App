import { useState } from 'react';

let last = 0;

/**
 * EP-115: a number of this form opening's own, for its data query's key. Without it a form
 * opened right after a save could be handed the previous opening's cached data, still being
 * refreshed, and keep that opening's record ids (EP-109 pins them), so its save is refused.
 * A background refresh of the same opening keeps the same key, so what was typed stays.
 */
export function useFormInstance(): number {
  const [instance] = useState(() => {
    last += 1;
    return last;
  });
  return instance;
}
