import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'score',
    // Its tests read back every bar, chord and numeral, so their time is the CPU's and the machine's load: alone,
    // most take under 2.4 s (E32's numerals, `seam.test.ts`'s chords), and past the default 5 s beside other runs. 20 s
    // is about eight times that (a round trip over a library of sections states its own), the timeout of a test that hangs (#325).
    testTimeout: 20_000,
    environment: 'node',
    // A pure package keeps no state between files and stubs nothing, so the files of a worker share their modules,
    // each evaluated once a worker rather than once a file (#471).
    isolate: false,
  },
});
