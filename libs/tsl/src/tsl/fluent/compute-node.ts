import { WHOLE } from "@effect-three/numbers";

import type { TslBinding, TslProgram, TslStatement } from "#/tsl/ast.ts";
import type { TslComputeNode, TslObjectUpdateCallback } from "#/tsl/build-types.ts";
import { computeKernel } from "#/tsl/ops.ts";

export const makeComputeNode = (
  statements: readonly TslStatement[],
  dispatchSize: readonly [number, number, number],
  options: Readonly<{
    workgroupSize?: readonly [number, number, number];
    onObjectUpdates?: readonly TslObjectUpdateCallback[];
  }> = {},
): TslComputeNode => {
  const workgroupSize: readonly [number, number, number] = options.workgroupSize ?? [
    WHOLE,
    WHOLE,
    WHOLE,
  ];
  const onObjectUpdates = options.onObjectUpdates ?? [];
  const [dx, dy, dz] = dispatchSize;
  const node: TslComputeNode = {
    kind: "compute",
    statements,
    workgroupSize,
    onObjectUpdates,
    dispatchSize: [dx, dy, dz],
    disposed: false,
    toProgram: (bindings: readonly TslBinding[] = []): TslProgram =>
      computeKernel("main", { bindings, statements, workgroupSize }),
    dispose: (): void => {
      node.disposed = true;
    },
  };
  return node;
};
