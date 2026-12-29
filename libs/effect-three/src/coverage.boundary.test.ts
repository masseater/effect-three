import { layer as nodeFsLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as nodePathLayer } from "@effect/platform-node-shared/NodePath";
import { Effect, FileSystem, Layer, ManagedRuntime, Path, String as Str } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { ZERO } from "#/numbers/index.ts";

import { vec3 } from "./index.ts";

/** @hime5 effect-three.test.coverage.node-layer */
const NODE_LAYER = Layer.mergeAll(nodeFsLayer, nodePathLayer);

/** @hime5 effect-three.test.coverage.node-runtime */
const NODE_RUNTIME = ManagedRuntime.make(NODE_LAYER);

const isRuntimeSource = (name: string): boolean => {
  if (!Str.endsWith(".ts")(name)) {
    return false;
  }
  if (Str.endsWith(".test.ts")(name) || Str.endsWith(".boundary.test.ts")(name)) {
    return false;
  }
  return !Str.endsWith(".test.fixture.ts")(name);
};

const scanEntry = (
  full: string,
  name: string,
  recurse: (
    dir: string,
  ) => Effect.Effect<readonly string[], Error, FileSystem.FileSystem | Path.Path>,
): Effect.Effect<readonly string[], Error, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* check() {
    const fs = yield* FileSystem.FileSystem;
    const info = yield* fs.stat(full);
    if (info.type === "Directory") {
      return yield* recurse(full);
    }
    if (isRuntimeSource(name)) {
      return [full];
    }
    return [];
  });

const listSourceFiles = (
  dir: string,
): Effect.Effect<readonly string[], Error, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* scanDir() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entries = yield* fs.readDirectory(dir);
    const results: string[] = [];
    for (const name of entries) {
      results.push(...(yield* scanEntry(path.join(dir, name), name, listSourceFiles)));
    }
    return results;
  });

const importsThree = (content: string): boolean =>
  Str.includes('from "three"')(content) ||
  Str.includes('from "three/')(content) ||
  Str.includes('from "@types/three"')(content) ||
  Str.includes('from "@types/three/')(content);

const findThreeOffenders = Effect.fn(function* findThreeOffenders() {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* listSourceFiles(import.meta.dirname);
  const found: string[] = [];
  for (const file of files) {
    const content = yield* fs.readFileString(file);
    if (importsThree(content)) {
      found.push(file);
    }
  }
  return found;
});

const readThreeVersionCheck = Effect.fn(function* readThreeVersionCheck() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const threePkg = path.resolve(import.meta.dirname, "../node_modules/three/package.json");
  const raw = yield* fs.readFileString(threePkg);
  const files = yield* listSourceFiles(import.meta.dirname);
  return {
    hasVersion: Str.includes('"version": "0.188.0"')(raw),
    fileCount: files.length,
  };
});

describe("three@0.188.0 runtime isolation and package boundary", () => {
  it("never imports three or @types/three from runtime source files", () =>
    NODE_RUNTIME.runPromise(
      findThreeOffenders().pipe(
        Effect.tap((offenders) =>
          Effect.sync(() => {
            expect(offenders).toStrictEqual([]);
          }),
        ),
      ),
    ));

  it("verifies parity tests run against three@0.188.0", () =>
    NODE_RUNTIME.runPromise(
      readThreeVersionCheck().pipe(
        Effect.tap((result) =>
          Effect.sync(() => {
            expect(result.hasVersion).toBe(true);
            expect(result.fileCount).toBeGreaterThan(ZERO);
            expect(vec3().x).toBe(ZERO);
          }),
        ),
      ),
    ));
});
