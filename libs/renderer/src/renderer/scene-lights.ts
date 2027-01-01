import { ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { areaLightSides } from "@effect-three/shading/lights";
import { Array as EffArray, Number as EffNumber, Option, Predicate, pipe } from "effect";

import type {
  LightDescriptor,
  LightInput,
  RgbColor,
  TextureDescriptor,
  TextureInput,
} from "#/types.ts";

import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import type { SceneDrawItem } from "./scene-collect.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { normalizeLightInput, normalizeTextureInput } from "./targets.ts";

/** @hime5 effect-three.renderer.scene-lights.least-lights */
const LEAST_LIGHTS = 8;

/** @hime5 effect-three.renderer.scene-lights.stride */
const LIGHT_VEC4_STRIDE = 4;

/** @hime5 effect-three.renderer.scene-lights.packed */
export interface PackedLights {
  readonly ambient: readonly [number, number, number];
  readonly counts: readonly [number, number, number];
  readonly capacity: number;
  readonly areaTable: Option.Option<TextureDescriptor>;
  readonly posType: Float32Array;
  readonly colorInt: Float32Array;
  readonly dirDecay: Float32Array;
  readonly spotParams: Float32Array;
}

export const isDirectLightKind = (kind: LightInput["kind"]): boolean =>
  kind === "directional" || kind === "point" || kind === "spot";

const scaledColor = (color: RgbColor, scale: number): readonly [number, number, number] => [
  color.red * scale,
  color.green * scale,
  color.blue * scale,
];

const spotCone = ({ angle, penumbra, projection }: LightDescriptor): readonly [number, number] => {
  if (Option.exists(projection, ({ shape }) => shape !== "cone")) {
    return [-TWO, -ONE];
  }
  const soft = EffNumber.clamp(penumbra, { minimum: ZERO, maximum: ONE });
  return [Math.cos(angle), Math.cos(angle * (ONE - soft))];
};

const packPointOrSpotLight = (target: PackedLights, light: LightDescriptor, off: number): void => {
  let kindCode = TWO;
  if (light.kind === "spot") {
    kindCode = THREE;
  }
  target.posType.set([light.position.x, light.position.y, light.position.zz, kindCode], off);
  const axis = vec3Normalize(vec3Sub(light.position, light.target));
  target.dirDecay.set([axis.x, axis.y, axis.zz, light.decay], off);
  target.spotParams.set(spotCone(light), off);
};

const packAreaLight = (target: PackedLights, light: LightDescriptor, off: number): void => {
  const { width, height } = areaLightSides(light);
  target.posType.set([light.position.x, light.position.y, light.position.zz], off);
  target.dirDecay.set([width.x, width.y, width.zz], off);
  target.spotParams.set([height.x, height.y, height.zz], off);
};

const packHemisphereLight = (target: PackedLights, light: LightDescriptor, off: number): void => {
  const up = vec3Normalize(light.position);
  target.posType.set([up.x, up.y, up.zz], off);
  target.dirDecay.set(scaledColor(light.groundColor, light.intensity), off);
};

const packDirectLight = (target: PackedLights, light: LightDescriptor, off: number): void => {
  target.colorInt.set([light.distance], off + THREE);
  if (light.kind === "directional") {
    const dir = vec3Normalize(vec3Sub(light.position, light.target));
    target.posType.set([dir.x, dir.y, dir.zz, ONE], off);
    return;
  }
  packPointOrSpotLight(target, light, off);
};

const isAreaLight = ({ kind, areaTable }: LightDescriptor): boolean =>
  kind === "rect-area" && Option.isSome(areaTable);

const sumAmbient = (lights: readonly LightDescriptor[]): PackedLights["ambient"] => {
  const total = { red: ZERO, green: ZERO, blue: ZERO };
  for (const { kind, color, intensity } of lights) {
    if (kind === "ambient") {
      total.red += color.red * intensity;
      total.green += color.green * intensity;
      total.blue += color.blue * intensity;
    }
  }
  return [total.red, total.green, total.blue];
};

/** @hime5 effect-three.renderer.scene-lights.layout */
export interface LightLayout {
  readonly capacity: number;
  readonly hasArea: boolean;
}

export const lightLayoutFor = (lights: readonly LightInput[] = []): LightLayout => {
  const listed = EffArray.map(normalizeLightInput)(lights);
  const packed = pipe(
    listed,
    EffArray.filter(
      ({ kind }) => isDirectLightKind(kind) || kind === "rect-area" || kind === "hemisphere",
    ),
  );
  const rounded = TWO ** Math.ceil(Math.log2(Math.max(ONE, packed.length)));
  return {
    capacity: Math.max(LEAST_LIGHTS, rounded),
    hasArea: pipe(listed, EffArray.some(isAreaLight)),
  };
};

const emptyLights = (capacity: number): PackedLights => {
  const bufSize = capacity * LIGHT_VEC4_STRIDE;
  return {
    ambient: [ZERO, ZERO, ZERO],
    counts: [ZERO, ZERO, ZERO],
    capacity,
    areaTable: Option.none(),
    posType: new Float32Array(bufSize),
    colorInt: new Float32Array(bufSize),
    dirDecay: new Float32Array(bufSize),
    spotParams: new Float32Array(bufSize),
  };
};

export const packSceneLights = (lights: readonly LightInput[] = []): PackedLights => {
  const listed = EffArray.map(normalizeLightInput)(lights);
  const packed = emptyLights(lightLayoutFor(lights).capacity);
  let slot = ZERO;
  const packGroup = (
    group: readonly LightDescriptor[],
    pack: (target: PackedLights, light: LightDescriptor, off: number) => void,
  ): number => {
    for (const light of group) {
      const off = slot * LIGHT_VEC4_STRIDE;
      packed.colorInt.set(scaledColor(light.color, light.intensity), off);
      pack(packed, light, off);
      slot += ONE;
    }
    return group.length;
  };
  const direct = pipe(
    listed,
    EffArray.filter(({ kind }) => isDirectLightKind(kind)),
  );
  const areas = pipe(listed, EffArray.filter(isAreaLight));
  const skies = pipe(
    listed,
    EffArray.filter(({ kind }) => kind === "hemisphere"),
  );
  return {
    ...packed,
    ambient: sumAmbient(listed),
    counts: [
      packGroup(direct, packDirectLight),
      packGroup(areas, packAreaLight),
      packGroup(skies, packHemisphereLight),
    ],
    areaTable: EffArray.head(areas).pipe(
      Option.flatMap(({ areaTable }) => areaTable),
      Option.map((read) => read()),
    ),
  };
};

export const resolveClearRgbaTuple = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
): readonly [number, number, number, number] => {
  const col = input.clearColor ?? state.getClearColor();
  return [col.red, col.green, col.blue, input.clearAlpha ?? state.getClearAlpha()];
};

export const resolveDrawIndexRangeCount = (item: SceneDrawItem, totalIndices: number): number => {
  if (item.hasExplicitRange) {
    return EffNumber.clamp(totalIndices - item.indexStart, {
      minimum: ZERO,
      maximum: item.indexCount,
    });
  }
  return totalIndices;
};

/** @hime5 effect-three.renderer.scene-lights.primitive-counts */
const PRIMITIVE_COUNTS = {
  "triangle-list": (count) => Math.floor(count / THREE),
  "line-list": (count) => Math.floor(count / TWO),
  "line-strip": (count) => Math.max(ZERO, count - ONE),
  "point-list": (count) => count,
} as const satisfies Record<SceneDrawItem["topology"], (count: number) => number>;

export const countPrimitives = (topology: SceneDrawItem["topology"], count: number): number =>
  PRIMITIVE_COUNTS[topology](count);

export const resolveTextureLabel = (texture: TextureInput): string =>
  normalizeTextureInput(texture).id;

export const shouldRunShadowPass = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
): boolean => state.getShadowMapEnabled() || Predicate.isNotUndefined(input.shadowCasters);

export const clampRangeByteLength = (
  totalBytes: number,
  byteOff: number,
  requestedBytes: number,
): number =>
  EffNumber.clamp(requestedBytes, {
    minimum: ZERO,
    maximum: Math.max(ZERO, totalBytes - byteOff),
  });
