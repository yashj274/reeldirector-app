import { track } from '@/src/analytics';

type BetaEvent = 'scan' | 'ai_request' | 'storyboard' | 'recording' | 'upload' | 'render' | 'export';
type BetaState = 'started' | 'completed' | 'failed';

export function logBeta(event: BetaEvent, state: BetaState) {
  // Every step of the reel flow becomes a dashboard event, except the noisiest starts.
  if (!(state === 'started' && (event === 'ai_request' || event === 'upload'))) track(`${event}_${state}`);
  if (__DEV__) console.info(`[beta] ${event}:${state}`);
}
