import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // JSX IS COMPILED HERE, whatever the web app's tsconfig says. `apps/web/tsconfig.json` sets
  // `jsx: preserve` because Next compiles JSX itself, and the bundler under Vitest 4 honours that
  // setting — so a test that imports a `.tsx` component was handed raw JSX and failed to parse
  // ("invalid JS syntax") before a single assertion ran. Vitest 2's bundler ignored the setting,
  // which is why this was never needed before. Tests are not built by Next, so they say so.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    /**
     * TEST FILES RUN ONE AT A TIME, because they share one database.
     *
     * Vitest runs files in parallel by default. Every integration test in this repo talks to
     * the same Postgres, and most of them are safe about it — they create a uniquely-named room
     * and delete it afterwards, so their writes cannot collide.
     *
     * SOME STATE IS NOT ROOM-SCOPED and cannot be made so. A route's status, a member's
     * enrolment, the seeded roster: these are single rows describing the whole system. A test
     * that needs to observe "this member has no usable route" has to set that row, and while it
     * is set every other file sees it too. S1.1c's route tests exposed exactly that — three
     * unrelated tests in other files failed in the full run and passed individually, which is
     * the worst shape a failure can have: it looks like flakiness and it is a real ordering
     * dependency.
     *
     * The alternatives were worse. Weakening the assertions that enumerate members would have
     * removed the checks that catch a roster changing by accident, which is most of what
     * S1.1a and S1.1b are for. Inventing per-test databases is a real answer and a much larger
     * change than this slice should make.
     *
     * COST: wall-clock. The suite's tests take ~30s of work; serialising trades a little
     * concurrency for the removal of a whole class of cross-file interference. Correctness of
     * the signal beats the clock in a suite whose job is to be believed.
     */
    fileParallelism: false,
    // Browser journeys are owned by Playwright. Without this explicit boundary Vitest tries to
    // collect Playwright's serial suite and fails before either runner can provide a useful result.
    //
    // COMPILED OUTPUT IS NOT A TEST SUITE. `tsc -b` writes each package's tests into its `dist/`
    // as `.test.js`. Vitest 2 excluded `dist` by default; Vitest 4 dropped that default, and the
    // first run on it collected twelve stale compiled copies and reported 1,170 tests where the
    // suite has 1,058. A count that includes yesterday's build is not a count.
    exclude: [...configDefaults.exclude, '**/dist/**', 'tests/e2e/**'],
  },
});
