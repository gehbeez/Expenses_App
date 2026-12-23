// Jest stand-in for expo-contacts (EP-087): the contacts and the permission a test sets, and
// how often the app asked. The native module is not available under Jest.
export interface MockContact {
  id: string;
  name?: string;
  phoneNumbers?: { number?: string }[];
}

export const state = {
  status: 'undetermined' as 'granted' | 'denied' | 'undetermined',
  canAskAgain: true,
  grantOnAsk: true,
  contacts: [] as MockContact[],
  fail: false,
  requests: 0,
  reads: 0,
};

export function reset() {
  state.status = 'undetermined';
  state.canAskAgain = true;
  state.grantOnAsk = true;
  state.contacts = [];
  state.fail = false;
  state.requests = 0;
  state.reads = 0;
}

export const PermissionStatus = {
  GRANTED: 'granted',
  DENIED: 'denied',
  UNDETERMINED: 'undetermined',
} as const;

export const Fields = { Name: 'name', PhoneNumbers: 'phoneNumbers' } as const;
export const SortTypes = { FirstName: 'firstName' } as const;

function response() {
  return {
    status: state.status,
    granted: state.status === 'granted',
    canAskAgain: state.canAskAgain,
    expires: 'never',
  };
}

export function getPermissionsAsync() {
  return Promise.resolve(response());
}

export function requestPermissionsAsync() {
  state.requests += 1;
  if (state.status === 'undetermined' || (state.status === 'denied' && state.canAskAgain)) {
    state.status = state.grantOnAsk ? 'granted' : 'denied';
    if (!state.grantOnAsk) state.canAskAgain = false;
  }
  return Promise.resolve(response());
}

export function getContactsAsync() {
  state.reads += 1;
  if (state.status !== 'granted') return Promise.reject(new Error('permission'));
  if (state.fail) return Promise.reject(new Error('read failed'));
  return Promise.resolve({ data: state.contacts, hasNextPage: false, hasPreviousPage: false });
}
