import { recordPage } from "@effect-three/pixel-scenes/page";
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
});
