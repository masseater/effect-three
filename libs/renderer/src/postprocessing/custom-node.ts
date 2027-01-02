import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslVec4 } from "@effect-three/tsl/tsl";
import { Effect, Option, Predicate } from "effect";

import { registerAstOwner } from "./pass-target.ts";
import type { NodeFrameContext } from "./pass-target.ts";
import { resolveVec4TslExpr } from "./texture-input.ts";
import type { TslVec4Expr } from "./texture-input.ts";

/** @hime5 effect-three.post.custom-node.node-update-mode */
export type NodeUpdateMode = "none" | "frame" | "render" | "object";

/** @hime5 effect-three.post.custom-node.custom-spec */
export interface CustomNodeSpec {
  readonly id?: string;
  readonly updateBeforeType?: NodeUpdateMode;
  readonly updateBefore?: (frame: NodeFrameContext) => Effect.Effect<void> | void;
  readonly setup?: () => TslVec4Expr;
  readonly dispose?: () => void;
}

/** @hime5 effect-three.post.custom-node.custom-node */
export interface CustomGraphNode extends TslVec4Expr {
  readonly id: string;
  readonly kind: "custom";
  updateBeforeType: NodeUpdateMode;
  readonly lastUpdatedFrame: number;
  readonly disposed: boolean;
  readonly setup: () => TslVec4Expr;
  readonly updateBefore: (frame: NodeFrameContext) => Effect.Effect<void>;
  readonly dispose: () => void;
}

const invokeCustomHook = <TFrame>(
  hookFn: ((frame: TFrame) => void | Effect.Effect<void>) | undefined,
  frame: TFrame,
): Effect.Effect<void> => {
  if (Predicate.isUndefined(hookFn)) {
    return Effect.void;
  }
  const res = hookFn(frame);
  if (Effect.isEffect(res)) {
    return res;
  }
  return Effect.void;
};

export const createCustomNode = (spec: CustomNodeSpec = {}): CustomGraphNode => {
  const setupFn = spec.setup ?? ((): TslVec4Expr => tslVec4(WHOLE, WHOLE, WHOLE, WHOLE));
  const base = resolveVec4TslExpr(setupFn());
  const selfRef: { current: Option.Option<CustomGraphNode> } = { current: Option.none() };
  let lastUpdatedFrame = -WHOLE;
  let disposed = false;
  const node: CustomGraphNode = {
    ...base,
    id: spec.id ?? "custom-node",
    kind: "custom",
    updateBeforeType: spec.updateBeforeType ?? "frame",
    get lastUpdatedFrame(): number {
      return lastUpdatedFrame;
    },
    get disposed(): boolean {
      return disposed;
    },
    setup: setupFn,
    updateBefore: (frame: NodeFrameContext): Effect.Effect<void> =>
      Effect.suspend(() => {
        const mode = Option.match(selfRef.current, {
          onNone: () => spec.updateBeforeType ?? "frame",
          onSome: (it) => it.updateBeforeType,
        });
        const frameId = frame.frameId ?? NOTHING;
        if (disposed || mode === "none" || (mode === "frame" && frameId === lastUpdatedFrame)) {
          return Effect.void;
        }
        lastUpdatedFrame = frameId;
        return invokeCustomHook(spec.updateBefore, frame);
      }),
    dispose: (): void => {
      if (!disposed) {
        disposed = true;
        Option.map(Option.fromUndefinedOr(spec.dispose), (fn) => {
          fn();
        });
      }
    },
  };
  selfRef.current = Option.some(node);
  registerAstOwner(base.ast, node);
  return node;
};
