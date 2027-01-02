import { Option } from "effect";

import type { Object3DChildRef } from "#/types.ts";

export const walkObjects = function* walkObjects(
  root: Object3DChildRef,
): Generator<Object3DChildRef> {
  yield root;
  for (const child of root.children) {
    yield* walkObjects(child);
  }
};

export const walkVisibleObjects = function* walkVisibleObjects(
  root: Object3DChildRef,
): Generator<Object3DChildRef> {
  if (!root.visible) {
    return;
  }
  yield root;
  for (const child of root.children) {
    yield* walkVisibleObjects(child);
  }
};

export const walkAncestors = function* walkAncestors(
  object: Pick<Object3DChildRef, "getParent">,
): Generator<Object3DChildRef> {
  const parent = object.getParent();
  if (Option.isSome(parent)) {
    yield parent.value;
    yield* walkAncestors(parent.value);
  }
};
