import { STEP } from "@effect-three/numbers";
import { Context, Effect, Fiber, Option, flow, pipe } from "effect";

import type { TslStatement } from "./ast.ts";
import type { TslObjectUpdateCallback } from "./build-types.ts";

/** @hime5 effect-three.tsl.active-scope.frame */
export interface MutableScopeFrame {
  readonly hoisted: TslStatement[];
  readonly statements: TslStatement[];
  readonly onObjectUpdates: TslObjectUpdateCallback[];
  readonly seenStmts: Set<TslStatement>;
  readonly seenUpdates: Set<TslObjectUpdateCallback>;
}

/** @hime5 effect-three.tsl.active-scope.labels */
interface ScopeLabels {
  readonly block: string;
  used: number;
}

/** @hime5 effect-three.tsl.active-scope.captured */
interface CapturedBlock {
  readonly statements: readonly TslStatement[];
  readonly onObjectUpdates: readonly TslObjectUpdateCallback[];
}

/** @hime5 effect-three.tsl.active-scope.scope */
export interface ActiveScope {
  readonly frame: MutableScopeFrame;
  readonly root: MutableScopeFrame;
  readonly labels: Option.Option<ScopeLabels>;
}

class TslScope extends Context.Service<TslScope, ActiveScope>()(
  "@effect-three/tsl/tsl/active-scope/TslScope",
) {}

export const activeScope = (): Option.Option<ActiveScope> =>
  pipe(
    Option.fromNullishOr(Fiber.getCurrent()),
    Option.flatMap(({ context }) => Context.getOption(context, TslScope)),
  );

export const hasActiveScope = (): boolean => Option.isSome(activeScope());

const emptyFrame = (): MutableScopeFrame => ({
  hoisted: [],
  statements: [],
  onObjectUpdates: [],
  seenStmts: new Set<TslStatement>(),
  seenUpdates: new Set<TslObjectUpdateCallback>(),
});

const captureIn = (
  body: () => void,
  label: Option.Option<string>,
): Effect.Effect<CapturedBlock> => {
  const outer = activeScope();
  const frame = emptyFrame();
  const root = Option.match(outer, { onNone: () => frame, onSome: (scope) => scope.root });
  const labels = Option.match(label, {
    onNone: () =>
      pipe(
        outer,
        Option.flatMap((scope) => scope.labels),
      ),
    onSome: (block) => Option.some({ block, used: 0 }),
  });
  return pipe(
    Effect.sync(body),
    Effect.provideService(TslScope, { frame, root, labels }),
    Effect.map(() => ({
      statements: [...frame.hoisted, ...frame.statements],
      onObjectUpdates: [...frame.onObjectUpdates],
    })),
  );
};

export const runCapturedBlock = flow(
  (body: () => void) => captureIn(body, Option.none()),
  Effect.runSync,
);

export const runLabelledBlock = flow(
  (label: string, body: () => void) => captureIn(body, Option.some(label)),
  Effect.runSync,
);

export const freshName = flow(
  (prefix: string) => Effect.fiberId.pipe(Effect.map((id) => `${prefix}_${String(id)}`)),
  Effect.runSync,
);

export const nextBlockLocal = (): string =>
  activeScope().pipe(
    Option.flatMap(({ labels }) => labels),
    Option.match({
      onNone: () => freshName("tsl_v"),
      onSome: (labels) => {
        const name = `${labels.block}_${String(labels.used)}`;
        labels.used += STEP;
        return name;
      },
    }),
  );
