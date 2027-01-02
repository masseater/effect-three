import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";
import { vi } from "vite-plus/test";

import { createMessageLog } from "./index.ts";

/** @hime5 effect-three.test.message-log.plan */
const PLAN = { runs: 200, messages: 12 } as const;

/** @hime5 effect-three.test.message-log.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [PLAN.messages];

type Own = ReturnType<typeof createMessageLog>;

/** @hime5 effect-three.test.message-log.write */
type Write = (kind: string, message: string, ...rest: readonly unknown[]) => void;

/** @hime5 effect-three.test.message-log.upstream */
const UPSTREAM = await vi.importActual<
  Omit<Own, "setConsoleFunction" | "getConsoleFunction"> & {
    readonly setConsoleFunction: (write: Write) => void;
  }
>("three");

/** @hime5 effect-three.test.message-log.message */
const MESSAGE = record({
  way: constantFrom("log", "warn", "error", "warnOnce"),
  message: constantFrom("Renderer: ready", "Renderer: slow", "Loader: lost"),
  detail: constantFrom("first", "second"),
});

/** @hime5 effect-three.test.message-log.messages */
const MESSAGES = record({
  takesOver: boolean(),
  sent: array(MESSAGE, { maxLength: PLAN.messages }),
});

const pageOf = (write: Write): Parameters<typeof createMessageLog>[0] => ({
  log: (message: unknown, ...rest: readonly unknown[]): void => {
    write("log", String(message), ...rest);
  },
  warn: (message: unknown, ...rest: readonly unknown[]): void => {
    write("warn", String(message), ...rest);
  },
  error: (message: unknown, ...rest: readonly unknown[]): void => {
    write("error", String(message), ...rest);
  },
});

/** @hime5 effect-three.test.message-log.diary */
interface Diary {
  readonly write: Write;
  readonly read: () => string;
}

const makeDiary = (): Diary => {
  const lines: string[] = [];
  return {
    write: (...words): void => {
      lines.push(EffArray.join(EffArray.map(String)(words), ","));
    },
    read: () => EffArray.join(lines, "|"),
  };
};

const makeOwn = (write: Write, takesOver: boolean): Own => {
  const own = createMessageLog(pageOf(write));
  if (takesOver) {
    own.setConsoleFunction(Option.some(write));
  }
  return own;
};

oracleProperty({
  id: "effect-three.page.message-log-writes-like-three",
  owns: ["src/page/message-log.ts#createMessageLog"],
  law: {
    statement: "Messages carry the same prefix and kind as in three, and repeats stay silent once.",
    authority: "three@0.188.0 log, warn, warnOnce and error",
    limits: "Three messages with two details, sent at most twelve times.",
  },
  histories: { arbitrary: MESSAGES, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: ({ takesOver, sent }, observe) => {
    const wrote = makeDiary();
    const wanted = makeDiary();
    const own = makeOwn(wrote.write, takesOver);
    UPSTREAM.setConsoleFunction(wanted.write);
    const round = String(process.hrtime.bigint());
    for (const [index, { way, message, detail }] of sent.entries()) {
      own[way](message, detail, round);
      UPSTREAM[way](message, detail, round);
      observe(`${String(index)} ${way}`, wrote.read() === wanted.read());
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three messages", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
