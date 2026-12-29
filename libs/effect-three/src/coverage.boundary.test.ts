import { layer as nodeFsLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as nodePathLayer } from "@effect/platform-node-shared/NodePath";
import { Effect, FileSystem, Layer, ManagedRuntime, Path, String as Str } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  animationClip,
  applyToneMapping,
  boxGeometry,
  catmullRomCurve3Point,
  compileWgsl,
  createOrbitControls,
  createPipeline,
  createPositionalAudio,
  createRay,
  directionalLight,
  exportGltfJson,
  parseObj,
  perspectiveCamera,
  sceneNode,
  standardMaterial,
  texture2D,
  vec3,
} from "./index.ts";

/** @hime5 effect-three.test.coverage.zero */
const ZERO = 0;

/** @hime5 effect-three.test.coverage.node-layer */
const NODE_LAYER = Layer.mergeAll(nodeFsLayer, nodePathLayer);

/** @hime5 effect-three.test.coverage.node-runtime */
const NODE_RUNTIME = ManagedRuntime.make(NODE_LAYER);

/** @hime5 effect-three.test.coverage.workspace-dirs */
const WORKSPACE_DIRS: readonly string[] = [
  "core",
  "math",
  "spatial",
  "tsl",
  "shading",
  "renderer",
  "runtime",
  "io",
  "effect-three",
];

/** @hime5 effect-three.test.coverage.subpath-exports */
const EXPECTED_SUBPATHS: readonly string[] = [
  '"."',
  '"./math"',
  '"./curves"',
  '"./geometry"',
  '"./scene"',
  '"./cameras"',
  '"./tsl"',
  '"./materials"',
  '"./lights"',
  '"./textures"',
  '"./renderer"',
  '"./postprocessing"',
  '"./animation"',
  '"./interaction"',
  '"./controls"',
  '"./loaders"',
  '"./exporters"',
  '"./audio"',
];

/** @hime5 effect-three.test.coverage.domain-exports */
const DOMAIN_EXPORTS: readonly unknown[] = [
  vec3,
  catmullRomCurve3Point,
  boxGeometry,
  sceneNode,
  perspectiveCamera,
  compileWgsl,
  standardMaterial,
  directionalLight,
  texture2D,
  applyToneMapping,
  createPipeline,
  animationClip,
  createRay,
  createOrbitControls,
  parseObj,
  exportGltfJson,
  createPositionalAudio,
];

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

const listAllWorkspaceSources = Effect.fn(function* listAllWorkspaceSources() {
  const path = yield* Path.Path;
  const libsRoot = path.resolve(import.meta.dirname, "../..");
  const files: string[] = [];
  for (const name of WORKSPACE_DIRS) {
    files.push(...(yield* listSourceFiles(path.join(libsRoot, name, "src"))));
  }
  return files;
});

const importsThree = (content: string): boolean =>
  Str.includes('from "three"')(content) ||
  Str.includes('from "three/')(content) ||
  Str.includes('from "@types/three"')(content) ||
  Str.includes('from "@types/three/')(content);

const hasDomainPlaceholder = (content: string): boolean =>
  Str.includes("Domain = {")(content) || Str.includes('domain: "')(content);

/** @hime5 effect-three.test.coverage.one */
const ONE = 1;

const inspectFile = (
  file: string,
): Effect.Effect<
  Readonly<{ file: string; isThree: boolean; isPlaceholder: boolean }>,
  Error,
  FileSystem.FileSystem
> =>
  Effect.gen(function* readAndCheck() {
    const fs = yield* FileSystem.FileSystem;
    const content = yield* fs.readFileString(file);
    return {
      file,
      isThree: importsThree(content),
      isPlaceholder: hasDomainPlaceholder(content),
    };
  });

const auditRuntimeSources = Effect.fn(function* auditRuntimeSources() {
  const files = yield* listAllWorkspaceSources();
  const threeOffenders: string[] = [];
  const placeholderOffenders: string[] = [];
  for (const file of files) {
    const result = yield* inspectFile(file);
    if (result.isThree) {
      threeOffenders.push(result.file);
    }
    if (result.isPlaceholder) {
      placeholderOffenders.push(result.file);
    }
  }
  return { fileCount: files.length, threeOffenders, placeholderOffenders };
});

const findMissingSubpaths = (pkgRaw: string): readonly string[] => {
  const missing: string[] = [];
  for (const subpath of EXPECTED_SUBPATHS) {
    if (!Str.includes(`${subpath}:`)(pkgRaw)) {
      missing.push(subpath);
    }
  }
  return missing;
};

const readPackageLedger = Effect.fn(function* readPackageLedger() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const threeRaw = yield* fs.readFileString(
    path.resolve(import.meta.dirname, "../node_modules/three/package.json"),
  );
  const selfRaw = yield* fs.readFileString(path.resolve(import.meta.dirname, "../package.json"));
  return {
    hasVersion: Str.includes('"version": "0.188.0"')(threeRaw),
    missingSubpaths: findMissingSubpaths(selfRaw),
  };
});

const allExportsCallable = (): boolean => {
  for (const entry of DOMAIN_EXPORTS) {
    if (typeof entry !== "function") {
      return false;
    }
  }
  return DOMAIN_EXPORTS.length === EXPECTED_SUBPATHS.length - ONE;
};

describe("three@0.188.0 runtime isolation and 12-domain capability ledger", () => {
  it("never imports three or @types/three and contains zero *Domain placeholders across libs/*/src", () =>
    NODE_RUNTIME.runPromise(
      auditRuntimeSources().pipe(
        Effect.tap((audit) =>
          Effect.sync(() => {
            expect(audit.fileCount).toBeGreaterThan(ZERO);
            expect(audit.threeOffenders).toStrictEqual([]);
            expect(audit.placeholderOffenders).toStrictEqual([]);
          }),
        ),
      ),
    ));

  it("exposes all 18 subpaths backed by real callable functions against three@0.188.0", () =>
    NODE_RUNTIME.runPromise(
      readPackageLedger().pipe(
        Effect.tap((ledger) =>
          Effect.sync(() => {
            expect(ledger.hasVersion).toBe(true);
            expect(ledger.missingSubpaths).toStrictEqual([]);
            expect(allExportsCallable()).toBe(true);
            expect(vec3().x).toBe(ZERO);
          }),
        ),
      ),
    ));
});
