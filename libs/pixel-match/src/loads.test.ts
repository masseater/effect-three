import { loadScripts, recordLoads } from "@effect-three/pixel-scenes/loads";
import { Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

describe("loaders report the files and counts that three reports", () => {
  it.each(loadScripts())("$name", (script) =>
    Effect.runPromise(
      Effect.gen(function* compare() {
        const { port, upstream } = yield* recordLoads(script);

        expect(port).toStrictEqual(upstream);
      }),
    ),
  );
});
