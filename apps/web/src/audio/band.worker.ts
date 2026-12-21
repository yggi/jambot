/**
 * The worker cells' live player runs in (yggi/cells decision 124): the band's
 * rig (`rig.ts`) compiled and rendered here, its blocks handed straight to the
 * worklet, so nothing the page does delays them. Its `from` lines read cells'
 * seed library. It renders nothing ahead of a load (`loadAhead: 0`): the band
 * reloads its rig at each change of style and presses its keys ahead of their
 * frames, and a key for a frame rendered ahead already is heard late
 * (yggi/cells#1279).
 */

import { resolveSeed } from '@yggi/cells';
import { type WorkerScope, serve } from '@yggi/cells/web/worker';

serve(self as unknown as WorkerScope, { resolve: resolveSeed, loadAhead: 0 });
