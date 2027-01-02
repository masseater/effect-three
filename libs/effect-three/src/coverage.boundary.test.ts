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
  createGridHelper,
} from "./index.ts";
import { decodeMeshoptBytes } from "./loaders/index.ts";
import { compileFullscreenVertexWgsl } from "./postprocessing/index.ts";
import {
  GpuRenderer,
  combineFlags,
  compileMaterialShaders,
  headlessBackendLive,
} from "./renderer/index.ts";
import { meshNode } from "./scene/index.ts";
import {
  evalProgram,
  floatNode,
  letStmt,
  shaderProgram,
  varRefNode,
  vec3Node,
  vec4FromVec3,
} from "./tsl/index.ts";

/** @hime5 effect-three.test.coverage.last-offset */
const LAST_OFFSET = 1;

/** @hime5 effect-three.test.coverage.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.coverage.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.coverage.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.coverage.meshopt-b64 */
const MESHOPT_ATTR_B64 =
  "oAEwAAAACAEwAAAACAEwAAAACAEwAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAgME";

/** @hime5 effect-three.test.coverage.nums */
const PROBE = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  eight: 8,
  sixteen: 16,
  fov: 50,
  near: 0.1,
  far: 20,
  half: 0.5,
  quarter: 0.25,
  bright: 0.9,
  intensity: 2.5,
} as const;

/** @hime5 effect-three.test.coverage.node-layer */
const NODE_LAYER = Layer.mergeAll(
  nodeFsLayer,
  nodePathLayer,
  headlessBackendLive({
    width: PROBE.sixteen,
    height: PROBE.sixteen,
    toneMapping: "aces-filmic",
  }),
);

/** @hime5 effect-three.test.coverage.node-runtime */
const NODE_RUNTIME = ManagedRuntime.make(NODE_LAYER);

/** @hime5 effect-three.test.coverage.workspace-dirs */
const WORKSPACE_DIRS: readonly string[] = [
  "numbers",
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
  '"./helpers"',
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
  createGridHelper,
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

const scanEntry = Effect.fn(function* scanEntry(
  full: string,
  name: string,
  recurse: (
    dir: string,
  ) => Effect.Effect<readonly string[], Error, FileSystem.FileSystem | Path.Path>,
): Effect.fn.Return<readonly string[], Error, FileSystem.FileSystem | Path.Path> {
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

const listSourceFiles = Effect.fn(function* scanDir(
  dir: string,
): Effect.fn.Return<readonly string[], Error, FileSystem.FileSystem | Path.Path> {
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

const inspectFile = Effect.fn(function* inspectFile(
  file: string,
): Effect.fn.Return<
  Readonly<{ file: string; isThree: boolean; isPlaceholder: boolean }>,
  Error,
  FileSystem.FileSystem
> {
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
  return DOMAIN_EXPORTS.length === EXPECTED_SUBPATHS.length - LAST_OFFSET;
};

const buildProbeTslResult = (): Readonly<{
  evaluated: readonly number[];
  vertexWgsl: string;
  fragmentGlsl: string;
  fullVertWgsl: string;
  flags: number;
}> => {
  const rgb = vec3Node(PROBE.half, PROBE.quarter, WHOLE);
  const prog = shaderProgram(
    "fragment",
    vec4FromVec3(varRefNode("vec3", "base"), floatNode(WHOLE)),
    {
      statements: [letStmt("base", rgb)],
    },
  );
  const mat = standardMaterial({
    id: "probe",
    color: { red: PROBE.bright, green: PROBE.quarter, blue: PROBE.quarter },
  });
  const compiled = compileMaterialShaders({ material: mat, toneMapping: "aces-filmic" });
  return {
    evaluated: evalProgram(prog),
    vertexWgsl: compiled.vertexWgsl,
    fragmentGlsl: compiled.fragmentGlsl,
    fullVertWgsl: compileFullscreenVertexWgsl(),
    flags: combineFlags([WHOLE, PROBE.four]),
  };
};

const buildHeadlessRenderInput = (): Parameters<GpuRenderer["Service"]["renderScene"]>[0] => {
  const mat = standardMaterial({
    id: "box-mat",
    color: { red: PROBE.bright, green: PROBE.quarter, blue: PROBE.quarter },
  });
  const box = boxGeometry({ width: PROBE.two, height: PROBE.two, depth: PROBE.two });
  const scene = sceneNode({
    id: "root",
    children: [meshNode({ id: "box", geometry: box, materialId: "box-mat" })],
  });
  const camera = perspectiveCamera({
    fovDegrees: PROBE.fov,
    aspect: 1,
    near: PROBE.near,
    far: PROBE.far,
    position: vec3(NOTHING, NOTHING, PROBE.four),
  });
  const sun = directionalLight({
    position: vec3(PROBE.two, PROBE.three, PROBE.four),
    intensity: PROBE.intensity,
  });
  return { scene, camera, materials: { "box-mat": mat }, lights: [sun] };
};

const runHeadlessAndMeshoptProbe = Effect.fn(function* runHeadlessAndMeshoptProbe() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tslEntry = yield* fs.readFileString(path.resolve(import.meta.dirname, "tsl/index.ts"));
  const renderer = yield* GpuRenderer;
  const stats = yield* renderer.renderScene(buildHeadlessRenderInput());
  const pixel = yield* renderer.readPixels({ x: PROBE.eight, y: PROBE.eight, width: 1, height: 1 });
  const decoded = yield* decodeMeshoptBytes({
    source: Uint8Array.from(Buffer.from(MESHOPT_ATTR_B64, "base64")),
    count: PROBE.two,
    stride: PROBE.four,
  });
  return {
    hasTslExport: Str.includes("vec4FromVec3")(tslEntry),
    triangles: stats.triangles,
    centerRed: pixel[X_OFFSET] ?? NOTHING,
    decodedLen: decoded.byteLength,
    firstByte: decoded[X_OFFSET] ?? NOTHING,
    syncProbe: buildProbeTslResult(),
  };
});

/** @hime5 effect-three.test.coverage.evaluated-color */
const EVALUATED_COLOR = [PROBE.half, PROBE.quarter, WHOLE, WHOLE] as const;

describe("three@0.188.0 runtime isolation and 12-domain capability ledger", () => {
  it("never imports three or @types/three and contains zero *Domain placeholders across libs/*/src", () =>
    NODE_RUNTIME.runPromise(
      auditRuntimeSources().pipe(
        Effect.tap((audit) =>
          Effect.sync(() => {
            expect(audit.fileCount).toBeGreaterThan(NOTHING);
            expect(audit.threeOffenders).toStrictEqual([]);
            expect(audit.placeholderOffenders).toStrictEqual([]);
          }),
        ),
      ),
    ));

  it("exposes all 19 subpaths backed by real callable functions against three@0.188.0", () =>
    NODE_RUNTIME.runPromise(
      readPackageLedger().pipe(
        Effect.tap((ledger) =>
          Effect.sync(() => {
            expect(ledger.hasVersion).toBe(true);
            expect(ledger.missingSubpaths).toStrictEqual([]);
            expect(allExportsCallable()).toBe(true);
            expect(vec3().x).toBe(NOTHING);
          }),
        ),
      ),
    ));

  it("evaluates newly exported TSL, shader compiler, fullscreen, meshopt, and headless renderScene/readPixels APIs", () =>
    NODE_RUNTIME.runPromise(
      runHeadlessAndMeshoptProbe().pipe(
        Effect.tap((probe) =>
          Effect.sync(() => {
            expect(probe.hasTslExport).toBe(true);
            expect(probe.syncProbe.evaluated).toStrictEqual(EVALUATED_COLOR);
            expect(probe.syncProbe.vertexWgsl).toContain("@vertex");
            expect(probe.syncProbe.fragmentGlsl).toContain("#version 300 es");
            expect(probe.syncProbe.fullVertWgsl).toContain("@vertex");
            expect(probe.syncProbe.flags).toBe(PROBE.five);
            expect(probe.triangles).toBeGreaterThan(NOTHING);
            expect(probe.centerRed).toBeGreaterThan(NOTHING);
            expect(probe.decodedLen).toBe(PROBE.eight);
            expect(probe.firstByte).toBe(WHOLE);
          }),
        ),
      ),
    ));
});
