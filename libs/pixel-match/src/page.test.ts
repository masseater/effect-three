import { recordGlFormats, recordGpuTimes, recordPage } from "@effect-three/pixel-scenes/page";
import { Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

describe("page parts match three", () => {
  it("makes the same canvas and follows the same release", () =>
    Effect.runPromise(
      Effect.gen(function* compare() {
        const { port, upstream } = yield* recordPage;

        expect(port).toStrictEqual(upstream);
      }),
    ));

  it("picks the same WebGL2 constants for every texture format", () =>
    Effect.runPromise(
      Effect.gen(function* compare() {
        const { port, upstream } = yield* recordGlFormats;

        expect(port).toStrictEqual(upstream);
      }),
    ));

  it.each(["webgl2", "webgpu"] as const)("times the GPU under the same rules on %s", (backend) =>
    Effect.runPromise(
      Effect.gen(function* compare() {
        const { port, upstream } = yield* recordGpuTimes(backend);

        expect(port).toStrictEqual(upstream);
      }),
    ),
  );
});
