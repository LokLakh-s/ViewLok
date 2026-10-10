// A playback's failure for the gateway's log: what failed (the report's message) and how the playback stood.
// A file the device could not read but Jellyfin's stream could is a warning: it plays, but says which files
// the device misjudges.

import type { PlaybackProblem } from '../playback/controller';
import { reportProblem } from '.';

export function reportPlayback({ cause, recovered, ...context }: PlaybackProblem): void {
  void reportProblem(recovered ? 'warning' : 'playback', cause, { ...context, recovered });
}
