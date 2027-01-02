import { NOTHING, SQUARED, TWICE, WHOLE } from "@effect-three/numbers";
import { createCubeRenderTarget } from "@effect-three/shading/textures";
import { Effect, Number as EffNumber, Option } from "effect";
import type { Scope } from "effect";

import type { CubeRenderTargetHandle } from "#/renderer/contract.ts";
import { environmentTexture } from "#/renderer/frame-state/index.ts";
import type { EnvironmentMap, EnvironmentTexture } from "#/renderer/frame-state/index.ts";
import type { CubeTextureHandle } from "#/types.ts";

import { createBackdropBlurFilter } from "./backdrop-blur-filter.ts";
import type { BlurPlan } from "./backdrop-blur-filter.ts";
import { captureMap, keepTargets, shadeFaces } from "./pmrem-pass.ts";
import type { PmremRenderHost } from "./pmrem-pass.ts";

/** @hime5 effect-three.renderer.backdrop-blur.limits */
const LIMITS = {
  steps: 9,
  sharpest: 64,
  reach: 6,
  smallest: 16,
  largest: 256,
  smallestSource: 256,
  largestSource: 512,
  sheetShare: 8,
  lobeWidths: 4,
  interpolation: 6,
  reconstruction: 3,
  leastTexels: 0.25,
  falloff: -0.5,
} as const;

const floorPower = (value: number): number => SQUARED ** Math.floor(Math.log2(value));

const clampPower = (value: number, smallest: number, largest: number): number =>
  EffNumber.clamp({ minimum: smallest, maximum: largest })(floorPower(value));

const sigmaFor = (blurriness: number): number => {
  const step = blurriness * LIMITS.steps - WHOLE;
  if (step < NOTHING) {
    return Math.max(step + WHOLE, NOTHING) / LIMITS.sharpest;
  }
  return SQUARED ** step / LIMITS.sharpest;
};

const bakedSigma = (sigma: number, texel: number, spacing: number): number => {
  const added =
    (texel * texel) / LIMITS.reconstruction + (spacing * spacing) / LIMITS.interpolation;
  return Math.max(Math.sqrt(Math.max(sigma * sigma - added, NOTHING)), LIMITS.leastTexels * texel);
};

const captureSize = (texture: EnvironmentTexture): number => {
  let detail = texture.width;
  if (texture.kind !== "cube") {
    detail = texture.width / LIMITS.sheetShare;
  }
  return clampPower(detail, LIMITS.smallestSource, LIMITS.largestSource);
};

const blurSize = (sigma: number): number =>
  clampPower(LIMITS.reach / sigma, LIMITS.smallest, LIMITS.largest);

const planBlur = (sigma: number, size: number, captured: number): BlurPlan => {
  const sourceSize = Math.min(size * TWICE, LIMITS.smallestSource);
  const spacing = TWICE / sourceSize;
  const sigmaLeft = bakedSigma(sigma, TWICE / size, spacing);
  const plan = {
    falloff: LIMITS.falloff / (sigmaLeft * sigmaLeft),
    level: Math.log2(captured / sourceSize),
    sourceSize,
  };
  if (size > LIMITS.smallest) {
    return { ...plan, radius: Math.ceil((LIMITS.lobeWidths * sigmaLeft) / spacing) };
  }
  return { ...plan, radius: 0 };
};

const acquireCapture = (size: number): Effect.Effect<CubeRenderTargetHandle, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.sync(() =>
      createCubeRenderTarget({
        size,
        format: "rgba16float",
        mipmaps: true,
        hasDepth: false,
      }),
    ),
    (target) =>
      Effect.sync(() => {
        target.dispose();
      }),
  );

/** @hime5 effect-three.renderer.backdrop-blur.request */
export interface BlurRequest {
  readonly scene: object;
  readonly map: EnvironmentMap;
  readonly blurriness: number;
}

/** @hime5 effect-three.renderer.backdrop-blur.baked */
interface BakedBlur {
  readonly texture: EnvironmentTexture;
  readonly version: unknown;
  readonly blurriness: number;
  readonly target: CubeRenderTargetHandle;
}

/** @hime5 effect-three.renderer.backdrop-blur.blurs */
export interface BackdropBlurs {
  readonly prepare: (request: BlurRequest) => Effect.Effect<void>;
  readonly lookup: (scene: object) => Option.Option<CubeTextureHandle>;
}

const versionOf = (texture: EnvironmentTexture): unknown => {
  if ("version" in texture) {
    return texture.version;
  }
  return texture.id;
};

const isCurrent = (baked: BakedBlur, { map, blurriness }: BlurRequest): boolean => {
  const texture = environmentTexture(map);
  return (
    baked.texture === texture &&
    baked.version === versionOf(texture) &&
    baked.blurriness === blurriness
  );
};

const targetOf = (before: Option.Option<BakedBlur>, size: number): CubeRenderTargetHandle =>
  before.pipe(
    Option.map(({ target }) => target),
    Option.filter((target) => target.size === size),
    Option.getOrElse(() =>
      createCubeRenderTarget({
        size,
        format: "rgba16float",
        mipmaps: false,
        hasDepth: false,
      }),
    ),
  );

const makeBaker = (
  host: PmremRenderHost,
): ((request: BlurRequest, before: Option.Option<BakedBlur>) => Effect.Effect<BakedBlur>) => {
  const filter = createBackdropBlurFilter();
  return Effect.fn(function* bake({ map, blurriness }, before) {
    const texture = environmentTexture(map);
    const sigma = sigmaFor(blurriness);
    const size = blurSize(sigma);
    const target = targetOf(before, size);
    const captured = yield* acquireCapture(captureSize(texture));
    yield* captureMap(host, captured, map);
    filter.read(captured.texture);
    filter.setPlan(planBlur(sigma, size, captured.size));
    yield* shadeFaces({ host, size }, target, { filter, format: "rgba16float" });
    return { texture, version: versionOf(texture), blurriness, target };
  }, Effect.scoped);
};

export const makeBackdropBlurs = (host: PmremRenderHost): BackdropBlurs => {
  const kept = new WeakMap<object, BakedBlur>();
  const bake = makeBaker(host);
  const keep = (scene: object, before: Option.Option<BakedBlur>, baked: BakedBlur): void => {
    if (Option.isSome(before) && before.value.target !== baked.target) {
      before.value.target.dispose();
    }
    kept.set(scene, baked);
  };
  return {
    prepare: (request): Effect.Effect<void> =>
      Effect.suspend(() => {
        const before = Option.fromUndefinedOr(kept.get(request.scene));
        if (Option.isSome(before) && isCurrent(before.value, request)) {
          return Effect.void;
        }
        return keepTargets(host, bake(request, before)).pipe(
          Effect.flatMap((baked) =>
            Effect.sync(() => {
              keep(request.scene, before, baked);
            }),
          ),
        );
      }),
    lookup: (scene) =>
      Option.fromUndefinedOr(kept.get(scene)).pipe(Option.map(({ target }) => target.texture)),
  };
};
