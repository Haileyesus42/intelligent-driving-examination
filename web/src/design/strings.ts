/** All user-facing text of the design system. Add `am` and `om` tables with the same keys to localise. */
const en = {
  loading: 'Loading',
  emptyTitle: 'Nothing to show',
  errorTitle: 'Could not load this',
  offlineTitle: 'You are offline',
  offlineBody: 'Showing what was already loaded. Changes are not being sent.',
  deniedTitle: 'No access',
  partialTitle: 'Partial data',
  retry: 'Try again',
  noVideo: 'No video',
  noVideoWhy: 'The server cannot serve recorded video yet.',
  simulated: 'Simulated feed',
  buffering: 'Buffering',
  cameraOffline: 'Camera offline',
  missingSegment: 'Segment missing',
  play: 'Play',
  pause: 'Pause',
  notAvailable: 'Not available',
  provisional: 'Provisional',
} as const;
export type StringKey = keyof typeof en;
export const t = (key: StringKey): string => en[key];
