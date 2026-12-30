import { calculateRunoutOdds, type RunoutOddsInput } from './runoutOdds';

self.onmessage = ({ data }: MessageEvent<RunoutOddsInput>) => {
  self.postMessage(calculateRunoutOdds(data));
};
