// Jest stand-in for expo-notifications (EP-033): records what the app schedules, with a
// permission the test sets. The native module is not available under Jest.
export interface Scheduled {
  identifier: string;
  content: { title: string; body: string; data: Record<string, unknown> };
  trigger: { type: string; date: Date; channelId: string };
}

export const state = {
  status: 'undetermined' as 'granted' | 'denied' | 'undetermined',
  canAskAgain: true,
  grantOnAsk: true,
  scheduled: [] as Scheduled[],
  channels: [] as { id: string; name: string }[],
  lastResponse: null as unknown,
  requests: 0,
};

export function reset() {
  state.status = 'undetermined';
  state.canAskAgain = true;
  state.grantOnAsk = true;
  state.scheduled = [];
  state.channels = [];
  state.lastResponse = null;
  state.requests = 0;
}

export const AndroidImportance = { DEFAULT: 3 };
export const PermissionStatus = {
  GRANTED: 'granted',
  DENIED: 'denied',
  UNDETERMINED: 'undetermined',
} as const;
export const SchedulableTriggerInputTypes = { DATE: 'date' };

export function setNotificationHandler() {}

export function getPermissionsAsync() {
  return Promise.resolve({ status: state.status, canAskAgain: state.canAskAgain });
}

export function requestPermissionsAsync() {
  state.requests += 1;
  if (state.grantOnAsk) state.status = 'granted';
  else {
    state.status = 'denied';
    state.canAskAgain = false;
  }
  return getPermissionsAsync();
}

export function setNotificationChannelAsync(id: string, channel: { name: string }) {
  state.channels.push({ id, name: channel.name });
  return Promise.resolve(null);
}

export function cancelAllScheduledNotificationsAsync() {
  state.scheduled = [];
  return Promise.resolve();
}

export function scheduleNotificationAsync(request: Scheduled) {
  state.scheduled.push(request);
  return Promise.resolve(request.identifier);
}

export function useLastNotificationResponse() {
  return state.lastResponse;
}

export function clearLastNotificationResponseAsync() {
  state.lastResponse = null;
  return Promise.resolve();
}
