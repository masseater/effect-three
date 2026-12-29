import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { integer, record } from "fast-check";

import type { DataArrayTextureHandle } from "./array-handle.ts";
import {
  createCanvasTexture,
  createCubeRenderTarget,
  createCubeTextureHandle,
  createDataArrayTexture,
  createDataTextureHandle,
  createDepthTexture,
  createStorageTexture,
  mipLevelCount,
  storageTexture,
} from "./index.ts";

/** @hime5 effect-three.test.tex-handles.zero */
const ZERO = 0;

/** @hime5 effect-three.test.tex-handles.one */
const ONE = 1;

/** @hime5 effect-three.test.tex-handles.two */
const TWO = 2;

/** @hime5 effect-three.test.tex-handles.four */
const FOUR = 4;

/** @hime5 effect-three.test.tex-handles.six */
const SIX = 6;

/** @hime5 effect-three.test.tex-handles.runs */
const RUNS = 100;

/** @hime5 effect-three.test.tex-handles.max-pow */
const MAX_POW = 5;

/** @hime5 effect-three.test.tex-handles.min-layers */
const MIN_LAYERS = 2;

/** @hime5 effect-three.test.tex-handles.max-layers */
const MAX_LAYERS = 8;

/** @hime5 effect-three.test.tex-handles.canvas-height */
const CANVAS_HEIGHT = 32;

/** @hime5 effect-three.test.tex-handles.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.tex-handles.authority */
const AUTHORITY =
  "Mutable texture handles track versions, layer updates, compare functions, canvas flags, and cube target disposal";

/** @hime5 effect-three.test.tex-handles.plan */
interface TextureHandlePlan {
  readonly sizePow: number;
  readonly layers: number;
  readonly targetLayer: number;
}

/** @hime5 effect-three.test.tex-handles.plan-arb */
const handlePlanArb = record({
  sizePow: integer({ min: ONE, max: MAX_POW }),
  layers: integer({ min: MIN_LAYERS, max: MAX_LAYERS }),
  targetLayer: integer({ min: ZERO, max: MAX_LAYERS - ONE }),
});

const readNeedsUpdate = (tex: Readonly<Pick<DataArrayTextureHandle, "needsUpdate">>): boolean =>
  tex.needsUpdate;

const prepareArrayLayerTrack = (
  size: number,
  layers: number,
  validLayer: number,
): Readonly<{ arrTex: DataArrayTextureHandle; trackedOk: boolean; counter: { count: number } }> => {
  const counter = { count: ZERO };
  const arrTex = createDataArrayTexture({
    width: size,
    height: size,
    layers,
    format: "rg8unorm",
    minFilter: "linear-mipmap-nearest",
    data: new Uint8Array(size * size * layers * TWO),
    dataReady: false,
    mipmapsAutoUpdate: false,
    onUpdate: (): void => {
      counter.count += ONE;
    },
  });
  arrTex.addLayerUpdate(validLayer);
  arrTex.addLayerUpdate(-ONE);
  arrTex.addLayerUpdate(layers);
  const trackedOk = arrTex.layerUpdates.size === ONE && arrTex.layerUpdates.has(validLayer);
  return { arrTex, trackedOk, counter };
};

const verifyDataArrayUpdates = (size: number, layers: number, rawLayer: number): boolean => {
  const { arrTex, trackedOk, counter } = prepareArrayLayerTrack(size, layers, rawLayer % layers);
  arrTex.needsUpdate = true;
  const versionAfterDirty = arrTex.version;
  arrTex.triggerUpdate();
  const dirtyAfterTrigger = readNeedsUpdate(arrTex);
  arrTex.clearLayerUpdates();
  const sizeAfterClear = arrTex.layerUpdates.size;
  arrTex.layers = layers + ONE;
  const desc = arrTex.toDescriptor();
  return (
    trackedOk &&
    versionAfterDirty === ONE &&
    counter.count === ONE &&
    !dirtyAfterTrigger &&
    sizeAfterClear === ZERO &&
    arrTex.depth === layers + ONE &&
    desc.depth === layers + ONE &&
    desc.format === "rg8unorm" &&
    desc.minFilter === "linear-mipmap-nearest" &&
    Option.isSome(desc.data)
  );
};

const verifyDataHandle = (size: number): boolean => {
  const dataTex = createDataTextureHandle({ width: size, height: size, format: "rg32float" });
  dataTex.width = size * TWO;
  dataTex.height = size * TWO;
  dataTex.depth = TWO;
  dataTex.data = new Uint16Array(size * size);
  const hasU16 = Option.isSome(dataTex.toDescriptor().data);
  dataTex.data = new Float32Array(size * size * TWO);
  dataTex.needsUpdate = true;
  return (
    hasU16 &&
    dataTex.width === size * TWO &&
    dataTex.height === size * TWO &&
    dataTex.depth === TWO &&
    dataTex.version === ONE &&
    dataTex.toDescriptor().format === "rg32float"
  );
};

const verifyStorageHandle = (size: number): boolean => {
  const storage = createStorageTexture({ width: size, height: size });
  storage.setSize(size * TWO, size);
  const storageDesc = storage.toDescriptor();
  storage.dispose();
  const immStorage = storageTexture({ width: size, height: size });
  return (
    storageDesc.kind === "storage" &&
    storageDesc.format === "rgba16float" &&
    storageDesc.width === size * TWO &&
    storage.version === ONE &&
    storage.disposed &&
    immStorage.kind === "storage"
  );
};

const verifyDepthAndCanvasHandles = (size: number): boolean => {
  const depthTex = createDepthTexture({
    width: size,
    height: size,
    format: "depth16unorm",
    compareFunction: "less-equal",
  });
  const initCmp = depthTex.toDescriptor().compareFunction;
  depthTex.compareFunction = "greater-equal";
  const nextDesc = depthTex.toDescriptor();
  const canvasTex = createCanvasTexture({
    source: { width: size, height: CANVAS_HEIGHT },
    flipY: false,
    premultiplyAlpha: true,
    colorSpace: "srgb",
    anisotropy: FOUR,
  });
  canvasTex.generateMipmaps = false;
  const blankCanvas = createCanvasTexture();
  const canvasDesc = canvasTex.toDescriptor();
  return (
    Option.isSome(initCmp) &&
    initCmp.value === "less-equal" &&
    Option.isSome(nextDesc.compareFunction) &&
    nextDesc.compareFunction.value === "greater-equal" &&
    nextDesc.format === "depth16unorm" &&
    canvasDesc.width === size &&
    canvasDesc.height === CANVAS_HEIGHT &&
    !canvasDesc.flipY &&
    canvasDesc.premultiplyAlpha &&
    !canvasDesc.mipmaps &&
    blankCanvas.width === ONE &&
    canvasDesc.anisotropy === FOUR
  );
};

const verifyCubeTargetHandle = (size: number): boolean => {
  const target = createCubeRenderTarget(size, { format: "rgba16float", mipmaps: true });
  target.size = size * TWO;
  target.format = "rgba8unorm";
  target.samples = FOUR;
  const objTarget = createCubeRenderTarget({ size, hasDepth: false });
  const desc = target.toDescriptor();
  target.dispose();
  return (
    target.width === size * TWO &&
    target.height === size * TWO &&
    desc.format === "rgba8unorm" &&
    target.samples === FOUR &&
    target.texture.width === size * TWO &&
    desc.isCube &&
    desc.depth === SIX &&
    desc.samples === FOUR &&
    !objTarget.hasDepth &&
    target.disposed &&
    target.texture.disposed
  );
};

const verifyCubeHandles = (size: number): boolean => {
  const cube = createCubeTextureHandle({
    size,
    format: "rgba16float",
    mipmaps: true,
    faces: [new Uint8Array(FOUR)],
  });
  cube.setFace(TWO, new Uint8Array(FOUR));
  const faceSetOk = cube.faces.length === SIX && Predicate.isNotUndefined(cube.faces[TWO]);
  const autoMipOk = cube.mipLevelCount === mipLevelCount(size, size);
  cube.mipmaps = false;
  const flatMipOk = cube.mipLevelCount === ONE;
  cube.mipLevelCount = FOUR;
  const overrideMipOk = cube.mipLevelCount === FOUR;
  return (
    faceSetOk &&
    autoMipOk &&
    flatMipOk &&
    overrideMipOk &&
    cube.version === ONE &&
    verifyCubeTargetHandle(size)
  );
};

const checkTextureHandlePlan = (plan: TextureHandlePlan): boolean => {
  const size = TWO ** plan.sizePow;
  return (
    verifyDataArrayUpdates(size, plan.layers, plan.targetLayer) &&
    verifyDataHandle(size) &&
    verifyStorageHandle(size) &&
    verifyDepthAndCanvasHandles(size) &&
    verifyCubeHandles(size)
  );
};

const pickTexHandleObs = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.textures.mutable-handles-preserve-state-and-descriptors",
  owns: [
    "src/textures/array-handle.ts#createDataArrayTexture",
    "src/textures/handle-base.ts#createDataTextureHandle",
    "src/textures/handle-base.ts#createStorageTexture",
    "src/textures/handle-base.ts#createDepthTexture",
    "src/textures/handle-base.ts#createCanvasTexture",
    "src/textures/cube-handles.ts#createCubeTextureHandle",
    "src/textures/cube-target.ts#createCubeRenderTarget",
    "src/textures/descriptors.ts#storageTexture",
  ],
  law: {
    statement:
      "Mutable texture handles preserve dimensions, layer update sets, depth compare modes, canvas flags, cube target sync, and version increments.",
    authority: AUTHORITY,
    limits: "Power-of-two sizes 2..32 and layer counts 2..8.",
  },
  histories: {
    arbitrary: handlePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("ok", checkTextureHandlePlan(plan));
  },
  check: (_plan, observations, expected) => {
    const val = pickTexHandleObs(observations, "ok");
    if (!Predicate.isBoolean(val) || val !== expected.ok) {
      return Option.fromUndefinedOr(differs("ok", "ok", val, expected.ok)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
