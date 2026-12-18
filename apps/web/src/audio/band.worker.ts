/**
 * The worker cells' live player runs in (yggi/cells decision 124): the band's
 * rig (`rig.ts`) compiled and rendered here, its blocks handed straight to the
 * worklet, so nothing the page does delays them. Its `from` lines read cells'
 * seed library.
 */

import { resolveSeed } from '@yggi/cells';
import { type WorkerScope, serve } from '@yggi/cells/web/worker';

serve(self as unknown as WorkerScope, { resolve: resolveSeed });
