import { FIVE, FOUR, HALF, NEG_ONE, ONE, SIX, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import {
  createCubeRenderTarget,
  createCubeTextureHandle,
  mipLevelCount,
} from "@effect-three/shading/textures";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import {
  tslCubeTexture,
  tslFloat,
  tslFn,
  tslLoop,
  tslSelect,
  tslUniform,
  tslUv,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Boolean as EffBoolean, Effect, Number as EffNumber, Option, Predicate } from "effect";
import type { Scope } from "effect";

import type {
  BackendInfo,
  CubeRenderTargetHandle,
  CubeTextureHandle,
  MaterialInput,
  NodeMaterialHandle,
  RenderTargetHandle,
  TextureDataArray,
  TextureFormat,
  TextureInput,
  TextureRegionUpload,
  Vec3,
  ViewportRect,
} from "#/types.ts";

import type { PmremOptions, SceneRenderInput } from "./scene-types.ts";
import { createRenderTarget } from "./targets.ts";
import { bytesPerPixelForFormat } from "./texture-formats.ts";

/** @hime5 effect-three.renderer.pmrem.default-size */
const DEFAULT_PMREM_SIZE = 64;

/** @hime5 effect-three.renderer.pmrem.fov */
const CUBE_FACE_FOV_DEG = 90;

/** @hime5 effect-three.renderer.pmrem.default-near */
const DEFAULT_PMREM_NEAR = 0.1;

/** @hime5 effect-three.renderer.pmrem.default-far */
const DEFAULT_PMREM_FAR = 100;

/** @hime5 effect-three.renderer.pmrem.ggx-samples */
const GGX_SAMPLE_COUNT = 16;

/** @hime5 effect-three.renderer.pmrem.golden-frac */
const GOLDEN_RATIO_FRAC = (Math.sqrt(FIVE) - ONE) * HALF;

/** @hime5 effect-three.renderer.pmrem.up-threshold */
const UP_AXIS_THRESHOLD = 0.999;

/** @hime5 effect-three.renderer.pmrem.min-alpha */
const MIN_GGX_ALPHA = 0.001;

/** @hime5 effect-three.renderer.pmrem.min-weight */
const MIN_WEIGHT_EPS = 0.0001;

/** @hime5 effect-three.renderer.pmrem.face-dir */
interface CubeFaceSpec {
  readonly target: Vec3;
  readonly up: Vec3;
  readonly axisX: readonly [number, number, number];
  readonly axisY: readonly [number, number, number];
  readonly axisZ: readonly [number, number, number];
}

/** @hime5 effect-three.renderer.pmrem.face-table */
const CUBE_FACE_SPECS: readonly CubeFaceSpec[] = [
  {
    target: { x: ONE, y: ZERO, zz: ZERO },
    up: { x: ZERO, y: NEG_ONE, zz: ZERO },
    axisX: [ZERO, ZERO, NEG_ONE],
    axisY: [ZERO, NEG_ONE, ZERO],
    axisZ: [ONE, ZERO, ZERO],
  },
  {
    target: { x: NEG_ONE, y: ZERO, zz: ZERO },
    up: { x: ZERO, y: NEG_ONE, zz: ZERO },
    axisX: [ZERO, ZERO, ONE],
    axisY: [ZERO, NEG_ONE, ZERO],
    axisZ: [NEG_ONE, ZERO, ZERO],
  },
  {
    target: { x: ZERO, y: ONE, zz: ZERO },
    up: { x: ZERO, y: ZERO, zz: ONE },
    axisX: [ONE, ZERO, ZERO],
    axisY: [ZERO, ZERO, ONE],
    axisZ: [ZERO, ONE, ZERO],
  },
  {
    target: { x: ZERO, y: NEG_ONE, zz: ZERO },
    up: { x: ZERO, y: ZERO, zz: NEG_ONE },
    axisX: [ONE, ZERO, ZERO],
    axisY: [ZERO, ZERO, NEG_ONE],
    axisZ: [ZERO, NEG_ONE, ZERO],
  },
  {
    target: { x: ZERO, y: ZERO, zz: ONE },
    up: { x: ZERO, y: NEG_ONE, zz: ZERO },
    axisX: [ONE, ZERO, ZERO],
    axisY: [ZERO, NEG_ONE, ZERO],
    axisZ: [ZERO, ZERO, ONE],
  },
  {
    target: { x: ZERO, y: ZERO, zz: NEG_ONE },
    up: { x: ZERO, y: NEG_ONE, zz: ZERO },
    axisX: [NEG_ONE, ZERO, ZERO],
    axisY: [ZERO, NEG_ONE, ZERO],
    axisZ: [ZERO, ZERO, NEG_ONE],
  },
];

/** @hime5 effect-three.renderer.pmrem.host */
export interface PmremRenderHost {
  readonly getBackendInfo: Effect.Effect<BackendInfo>;
  readonly setRenderTarget: (target: RenderTargetHandle | null) => Effect.Effect<void>;
  readonly getRenderTarget: Effect.Effect<Option.Option<RenderTargetHandle>>;
  readonly setViewport: (rect: ViewportRect | null) => Effect.Effect<void>;
  readonly getViewport: Effect.Effect<Option.Option<ViewportRect>>;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<unknown>;
  readonly renderFullscreenQuad: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
  readonly readRenderTargetPixels: (target: RenderTargetHandle) => Effect.Effect<Uint8Array>;
  readonly initTexture: (texture: TextureInput) => Effect.Effect<void>;
  readonly uploadTextureRegion: (
    texture: TextureInput,
    region: TextureRegionUpload,
  ) => Effect.Effect<void>;
}

/** @hime5 effect-three.renderer.pmrem.prefilter-rig */
interface GgxPrefilterRig {
  readonly material: NodeMaterialHandle;
  readonly setFaceAndRoughness: (face: CubeFaceSpec, roughness: number) => void;
}

const wrapPixelsForFormat = (bytes: Uint8Array, format: TextureFormat): TextureDataArray => {
  if (format === "rgba32float" || format === "rg32float") {
    return new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / FOUR));
  }
  if (format === "rgba16float" || format === "rg16float") {
    return new Uint16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / TWO));
  }
  return bytes;
};

const makeFaceCamera = (
  face: CubeFaceSpec,
  clip: Readonly<{ near: number; far: number }>,
): ReturnType<typeof perspectiveCamera> =>
  cameraLookAt(
    perspectiveCamera({
      fovDegrees: CUBE_FACE_FOV_DEG,
      aspect: ONE,
      near: clip.near,
      far: clip.far,
      position: { x: ZERO, y: ZERO, zz: ZERO },
    }),
    face.target,
    face.up,
  );

const resolveCubeTarget = (options: PmremOptions): CubeRenderTargetHandle => {
  if (Predicate.isNotUndefined(options.target)) {
    return options.target;
  }
  return createCubeRenderTarget({
    id: "pmrem-env",
    size: Math.max(ONE, Math.trunc(options.size ?? DEFAULT_PMREM_SIZE)),
    format: "rgba16float",
    mipmaps: true,
    hasDepth: false,
  });
};

type AnyTslExpr = ReturnType<ReturnType<typeof tslFloat>["add"]>;

const buildGgxTangentBasis = (
  normDir: AnyTslExpr,
): Readonly<{ tangent: ReturnType<typeof tslVec3>; bitangent: ReturnType<typeof tslVec3> }> => {
  const useZ = normDir.zz.abs().lessThan(UP_AXIS_THRESHOLD);
  const upVec = tslSelect(useZ, tslVec3(ZERO, ZERO, ONE), tslVec3(ONE, ZERO, ZERO));
  const tangent = upVec.cross(normDir).normalize().toVar("pmrem_t");
  const bitangent = normDir.cross(tangent).toVar("pmrem_b");
  return { tangent, bitangent };
};

const sampleGgxHalfVec = (
  idxF: AnyTslExpr,
  alphaSq: AnyTslExpr,
  basis: Readonly<{
    normDir: AnyTslExpr;
    tangent: AnyTslExpr;
    bitangent: AnyTslExpr;
  }>,
): AnyTslExpr => {
  const xi1 = idxF.add(HALF).div(GGX_SAMPLE_COUNT);
  const phi = idxF.mul(GOLDEN_RATIO_FRAC).fract().mul(TWO_PI);
  const denom = tslFloat(ONE).add(alphaSq.sub(ONE).mul(xi1));
  const cosTheta = tslFloat(ONE).sub(xi1).div(denom).max(ZERO).sqrt();
  const sinTheta = tslFloat(ONE).sub(cosTheta.mul(cosTheta)).max(ZERO).sqrt();
  return basis.tangent
    .mul(phi.cos().mul(sinTheta))
    .add(basis.bitangent.mul(phi.sin().mul(sinTheta)))
    .add(basis.normDir.mul(cosTheta))
    .normalize();
};

const buildGgxPrefilterNode = (
  sourceCube: CubeTextureHandle,
  uniforms: Readonly<{
    axisX: ReturnType<typeof tslUniform<readonly [number, number, number]>>;
    axisY: ReturnType<typeof tslUniform<readonly [number, number, number]>>;
    axisZ: ReturnType<typeof tslUniform<readonly [number, number, number]>>;
    roughness: ReturnType<typeof tslUniform<number>>;
  }>,
): ReturnType<typeof tslFn> =>
  tslFn(() => {
    const st = tslUv().mul(TWO).sub(ONE);
    const normDir = uniforms.axisZ
      .add(uniforms.axisX.mul(st.x))
      .add(uniforms.axisY.mul(st.y))
      .normalize()
      .toVar("pmrem_n");
    const basis = { normDir, ...buildGgxTangentBasis(normDir) };
    const alpha = uniforms.roughness.mul(uniforms.roughness).max(MIN_GGX_ALPHA).toVar("pmrem_a");
    const alphaSq = alpha.mul(alpha).toVar("pmrem_a2");
    const acc = tslVec3(ZERO, ZERO, ZERO).toVar("pmrem_acc");
    const weightSum = tslFloat(ZERO).toVar("pmrem_w");
    tslLoop(GGX_SAMPLE_COUNT, ({ index }) => {
      const halfVec = sampleGgxHalfVec(tslFloat(index), alphaSq, basis);
      const lightDir = halfVec.mul(normDir.dot(halfVec).mul(TWO)).sub(normDir).normalize();
      const nDotL = normDir.dot(lightDir).max(ZERO);
      acc.addAssign(tslCubeTexture(sourceCube, lightDir).rgb.mul(nDotL));
      weightSum.addAssign(nDotL);
    });
    return tslVec4(acc.div(weightSum.max(MIN_WEIGHT_EPS)), ONE);
  });

const createGgxPrefilterRig = (
  sourceCube: CubeTextureHandle,
  coordinateSystem: BackendInfo["coordinateSystem"],
): GgxPrefilterRig => {
  let rowSign = ONE;
  if (coordinateSystem === "webgl2") {
    rowSign = NEG_ONE;
  }
  const axisX = tslUniform<readonly [number, number, number]>(
    [ONE, ZERO, ZERO],
    "vec3",
    "uPmremAxisX",
  );
  const axisY = tslUniform<readonly [number, number, number]>(
    [ZERO, NEG_ONE, ZERO],
    "vec3",
    "uPmremAxisY",
  );
  const axisZ = tslUniform<readonly [number, number, number]>(
    [ZERO, ZERO, ONE],
    "vec3",
    "uPmremAxisZ",
  );
  const roughness = tslUniform<number>(ZERO, "float", "uPmremRoughness");
  const outputNode = buildGgxPrefilterNode(sourceCube, { axisX, axisY, axisZ, roughness })();
  const material = createNodeMaterial({
    id: `${sourceCube.id}-ggx-mat`,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    outputNode,
  });
  return {
    material,
    setFaceAndRoughness: (face: CubeFaceSpec, roughVal: number): void => {
      axisX.value = face.axisX;
      axisY.value = [
        face.axisY[ZERO] * rowSign,
        face.axisY[ONE] * rowSign,
        face.axisY[TWO] * rowSign,
      ];
      axisZ.value = face.axisZ;
      roughness.value = roughVal;
    },
  };
};

const captureRawCubeFaces = (
  host: PmremRenderHost,
  sceneInput: SceneRenderInput,
  spec: Readonly<{
    sourceCube: CubeTextureHandle;
    clip: Readonly<{ near: number; far: number }>;
  }>,
): Effect.Effect<void> => {
  const faceRt = createRenderTarget({
    id: `${spec.sourceCube.id}-capture`,
    width: spec.sourceCube.width,
    height: spec.sourceCube.height,
    format: spec.sourceCube.format,
    hasDepth: true,
  });
  return Effect.gen(function* drawRawFaces() {
    yield* host.setRenderTarget(faceRt);
    for (let faceIdx = ZERO; faceIdx < SIX; faceIdx += ONE) {
      const face = CUBE_FACE_SPECS[faceIdx];
      if (Predicate.isNotUndefined(face)) {
        yield* host.renderScene({ ...sceneInput, camera: makeFaceCamera(face, spec.clip) });
        const raw = yield* host.readRenderTargetPixels(faceRt);
        spec.sourceCube.setFace(faceIdx, wrapPixelsForFormat(raw, spec.sourceCube.format));
      }
    }
    yield* host.initTexture(spec.sourceCube);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        faceRt.dispose();
      }),
    ),
  );
};

const renderSingleMipLevel = (
  host: PmremRenderHost,
  cubeTarget: CubeRenderTargetHandle,
  spec: Readonly<{ mip: number; mipSize: number; roughness: number; rig: GgxPrefilterRig }>,
): Effect.Effect<void> => {
  const mipRt = createRenderTarget({
    id: `${cubeTarget.id}-mip-${String(spec.mip)}`,
    width: spec.mipSize,
    height: spec.mipSize,
    format: cubeTarget.format,
    hasDepth: false,
  });
  const bpp = bytesPerPixelForFormat(cubeTarget.format);
  return Effect.gen(function* drawMipFaces() {
    for (let faceIdx = ZERO; faceIdx < SIX; faceIdx += ONE) {
      const face = CUBE_FACE_SPECS[faceIdx];
      if (Predicate.isNotUndefined(face)) {
        spec.rig.setFaceAndRoughness(face, spec.roughness);
        yield* host.renderFullscreenQuad(mipRt, spec.rig.material);
        const bytes = yield* host.readRenderTargetPixels(mipRt);
        const typed = wrapPixelsForFormat(bytes, cubeTarget.format);
        if (spec.mip === ZERO) {
          cubeTarget.texture.setFace(faceIdx, typed);
        }
        yield* host.uploadTextureRegion(cubeTarget.texture, {
          mipLevel: spec.mip,
          origin: [ZERO, ZERO, faceIdx],
          size: [spec.mipSize, spec.mipSize, ONE],
          data: typed,
          bytesPerRow: spec.mipSize * bpp,
        });
      }
    }
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        mipRt.dispose();
      }),
    ),
  );
};

const copyRawMipZero = (
  host: PmremRenderHost,
  cubeTarget: CubeRenderTargetHandle,
  sourceCube: CubeTextureHandle,
): Effect.Effect<void> => {
  const bpp = bytesPerPixelForFormat(cubeTarget.format);
  return Effect.gen(function* copyFaces() {
    for (let faceIdx = ZERO; faceIdx < SIX; faceIdx += ONE) {
      const typed = sourceCube.faces[faceIdx];
      if (Predicate.isNotUndefined(typed)) {
        cubeTarget.texture.setFace(faceIdx, typed);
        yield* host.uploadTextureRegion(cubeTarget.texture, {
          mipLevel: ZERO,
          origin: [ZERO, ZERO, faceIdx],
          size: [cubeTarget.size, cubeTarget.size, ONE],
          data: typed,
          bytesPerRow: cubeTarget.size * bpp,
        });
      }
    }
  });
};

const acquirePrefilterRig = (
  host: PmremRenderHost,
  sourceCube: CubeTextureHandle,
): Effect.Effect<ReturnType<typeof createGgxPrefilterRig>, never, Scope.Scope> =>
  Effect.acquireRelease(
    host.getBackendInfo.pipe(
      Effect.map(({ coordinateSystem }) => createGgxPrefilterRig(sourceCube, coordinateSystem)),
    ),
    (rig) =>
      Effect.sync(() => {
        rig.material.dispose();
      }),
  );

const prefilterCubeMipChain = (
  host: PmremRenderHost,
  cubeTarget: CubeRenderTargetHandle,
  spec: Readonly<{ sourceCube: CubeTextureHandle; sigma: number }>,
): Effect.Effect<void> => {
  const mipCount = mipLevelCount(cubeTarget.size, cubeTarget.size);
  const maxMip = Math.max(ONE, mipCount - ONE);
  return Effect.gen(function* runMips() {
    const rig = yield* acquirePrefilterRig(host, spec.sourceCube);
    cubeTarget.texture.mipmaps = true;
    cubeTarget.texture.mipLevelCount = mipCount;
    yield* host.initTexture(cubeTarget.texture);
    for (let mip = ZERO; mip < mipCount; mip += ONE) {
      const mipSize = Math.max(ONE, Math.floor(cubeTarget.size / TWO ** mip));
      const baseRough = mip / maxMip;
      const roughness = EffNumber.clamp(Math.max(baseRough, spec.sigma), {
        minimum: ZERO,
        maximum: ONE,
      });
      yield* EffBoolean.match(mip === ZERO && roughness <= MIN_GGX_ALPHA, {
        onTrue: () => copyRawMipZero(host, cubeTarget, spec.sourceCube),
        onFalse: () => renderSingleMipLevel(host, cubeTarget, { mip, mipSize, roughness, rig }),
      });
    }
  }).pipe(Effect.scoped);
};

export const executePmremFromScene = (
  host: PmremRenderHost,
  sceneInput: SceneRenderInput,
  options: PmremOptions = {},
): Effect.Effect<CubeRenderTargetHandle> =>
  Effect.gen(function* runPmrem() {
    const cubeTarget = resolveCubeTarget(options);
    const sourceCube = createCubeTextureHandle({
      id: `${cubeTarget.id}-src`,
      size: cubeTarget.size,
      format: cubeTarget.format,
      mipmaps: false,
    });
    const prevTarget = yield* host.getRenderTarget;
    const prevViewport = yield* host.getViewport;
    yield* host.setViewport(Option.getOrNull(Option.none()));
    const clip = {
      near: options.near ?? DEFAULT_PMREM_NEAR,
      far: options.far ?? DEFAULT_PMREM_FAR,
    };
    yield* captureRawCubeFaces(host, sceneInput, { sourceCube, clip }).pipe(
      Effect.andThen(
        prefilterCubeMipChain(host, cubeTarget, { sourceCube, sigma: options.sigma ?? ZERO }),
      ),
      Effect.ensuring(
        Effect.gen(function* restoreHost() {
          sourceCube.dispose();
          yield* host.setViewport(Option.getOrNull(prevViewport));
          yield* host.setRenderTarget(Option.getOrNull(prevTarget));
        }),
      ),
    );
    return cubeTarget;
  });
