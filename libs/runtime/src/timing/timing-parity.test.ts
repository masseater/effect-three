import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { array, boolean, constantFrom, double, record } from "fast-check";
import { Timer } from "three";
import { vi } from "vite-plus/test";

import { createClock, createTimer } from "./index.ts";

/** @hime5 effect-three.test.timing.plan */
const PLAN = { runs: 200, longest: 400, operations: 24, begin: 5000, hideAbove: 200 } as const;

/** @hime5 effect-three.test.timing.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.timing.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 runtime.timing.timing-parity-test.any-timer */
type AnyTimer = Omit<Timer, "setTimescale" | "reset" | "update"> &
  Pick<ReturnType<typeof createTimer>, "dispose"> & {
    readonly setTimescale: (timescale: number) => unknown;
    readonly reset: () => unknown;
    readonly update: (timestamp?: number) => unknown;
  };

type AnyClock = ReturnType<typeof createClock>;

/** @hime5 effect-three.test.timing.upstream */
const UPSTREAM = await vi.importActual<{
  readonly Clock: new (autoStart: boolean) => AnyClock;
}>("three");

/** @hime5 effect-three.test.timing.subject */
interface Subject {
  readonly timer: AnyTimer;
  readonly clock: AnyClock;
}

/** @hime5 effect-three.test.timing.stage */
interface Stage {
  readonly subjects: readonly Subject[];
  readonly page: EventTarget;
}

const isDocument = (page: object): page is Document => "hidden" in page;

/** @hime5 runtime.timing.timing-parity-test.operation */
type Operation = (stage: Readonly<Stage>, amount: number) => readonly unknown[];

const withTimers =
  (act: (timer: AnyTimer, amount: number) => unknown): Operation =>
  ({ subjects }, amount) =>
    EffArray.map(({ timer }: Subject) => act(timer, amount))(subjects);

const withClocks =
  (act: (clock: AnyClock) => unknown): Operation =>
  ({ subjects }) =>
    EffArray.map(({ clock }: Subject) => act(clock))(subjects);
/** @hime5 effect-three.test.timing.operations */
const OPERATIONS: Readonly<Record<string, Operation>> = {
  update: withTimers((timer) => timer.update()),
  updateTo: withTimers((timer, amount) => timer.update(PLAN.begin + amount)),
  timescale: withTimers((timer, amount) => timer.setTimescale(amount / PLAN.longest)),
  reset: withTimers((timer) => timer.reset()),
  disconnect: withTimers((timer) => {
    timer.disconnect();
  }),
  connect: ({ subjects, page }) =>
    EffArray.map(({ timer }: Subject) => {
      if (isDocument(page)) {
        timer.disconnect();
        timer.connect(page);
      }
      return page;
    })(subjects),
  hide: ({ page }, amount) => {
    Object.assign(page, { hidden: amount > PLAN.hideAbove });
    return [page.dispatchEvent(new Event("visibilitychange"))];
  },
  start: withClocks((clock) => {
    clock.start();
  }),
  stop: withClocks((clock) => {
    clock.stop();
  }),
  delta: withClocks((clock) => clock.getDelta()),
  elapsed: withClocks((clock) => clock.getElapsedTime()),
};

const readState = ({ timer, clock }: Subject): readonly unknown[] => [
  timer.getDelta(),
  timer.getElapsed(),
  timer.getTimescale(),
  clock.startTime,
  clock.oldTime,
  clock.elapsedTime,
  clock.running,
  clock.autoStart,
];

const staysAlike = (stage: Stage, kind: string, amount: number): boolean => {
  const act = Option.fromUndefinedOr(OPERATIONS[kind]);
  if (Option.isSome(act)) {
    act.value(stage, amount);
  }
  const [own, upstream] = EffArray.map(readState)(stage.subjects);
  return String(own) === String(upstream);
};

/** @hime5 effect-three.test.timing.step */
const timingStep = record({
  kind: constantFrom(...EffRecord.keys(OPERATIONS)),
  wait: double({ min: 0, max: PLAN.longest, noNaN: true }),
  amount: double({ min: 0, max: PLAN.longest, noNaN: true }),
});

oracleProperty({
  id: "effect-three.timing.timer-and-clock-keep-time-like-three",
  owns: ["src/timing/timer.ts#createTimer", "src/timing/clock.ts#createClock"],
  law: {
    statement: "Updating, scaling, resetting, hiding and stopping keep the same times as three.",
    authority: "three@0.188.0 Timer and Clock",
    limits: "Up to twenty-four operations with at most 400 milliseconds between them.",
  },
  histories: {
    arbitrary: record({
      autoStart: boolean(),
      steps: array(timingStep, { minLength: 4, maxLength: PLAN.operations }),
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: ({ autoStart, steps }, observe) => {
    let now: number = PLAN.begin;
    const watch = vi.spyOn(performance, "now").mockReturnValue(now);
    const stage: Stage = {
      page: Object.assign(new EventTarget(), { hidden: false }),
      subjects: [
        { timer: createTimer(), clock: createClock(autoStart) },
        { timer: new Timer(), clock: new UPSTREAM.Clock(autoStart) },
      ],
    };
    for (const [index, { kind, wait, amount }] of steps.entries()) {
      now += wait;
      watch.mockReturnValue(now);
      observe(`${String(index)} ${kind}`, staysAlike(stage, kind, amount));
    }
    watch.mockRestore();
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three timing state", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
