import {
  linearToSrgb,
  vec3Add,
  vec3ApplyMat4,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { LAST_OFFSET, MIDPOINT, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Number as EffNumber, Option } from "effect";

import { applyToneMapping } from "#/output-color/index.ts";
import type { FogDescriptor, Vec3 } from "#/renderer/contract.ts";
import { isDirectLightKind } from "#/renderer/frame-state/index.ts";
import { resolveShadingFeatures } from "#/renderer/lighting/index.ts";
import type {
  DirectionalShadowCasterHandle,
  LightDescriptor,
  Mat4,
  MaterialDescriptor,
  RgbColor,
  TextureDescriptor,
  ToneMappingKind,
} from "#/types.ts";

import type { Vec2 } from "./contract.ts";
import {
  addRgb,
  evaluateFogFactor,
  evaluateLightContribution,
  sampleTexture2D,
  shadeArea,
  shadeDirect,
  shadeIndirect,
} from "./headless-area.ts";
import type { HeadlessSurface } from "./headless-area.ts";

export type { RendererRuntimeState } from "#/renderer/frame-state/index.ts";
export {
  createRendererRuntimeState,
  makeTrackedTextureOps,
  packRgbaBytesToFormatBytes,
  packRgbaFloatToFormatBytes,
  resolveClearRgbaTuple,
} from "#/renderer/frame-state/index.ts";

export { mat4Identity, mat4Multiply } from "@effect-three/math/math";

/** @hime5 effect-three.renderer.headless-shading.shadow-map */
export interface HeadlessShadowMap {
  readonly width: number;
  readonly height: number;
  readonly depthBuf: Float32Array;
  readonly lightSlot: number;
  readonly shadowMap: DirectionalShadowCasterHandle["shadowMap"];
}

/** @hime5 effect-three.renderer.headless-shading.frag-input */
interface FragmentInput {
  readonly worldPos: Vec3;
  readonly normal: Vec3;
  readonly uv: Vec2;
  readonly depth: number;
  readonly material: MaterialDescriptor;
  readonly albedoTex: Option.Option<TextureDescriptor>;
}

/** @hime5 effect-three.renderer.headless-shading.env */
export interface ShadingEnv {
  readonly toneMapping: ToneMappingKind;
  readonly exposure: number;
  readonly cameraPos: Vec3;
  readonly cameraNear: number;
  readonly cameraFar: number;
  readonly viewMatrix: Mat4;
  readonly fog: Option.Option<FogDescriptor>;
  readonly lights: readonly LightDescriptor[];
  readonly shadowMaps?: readonly HeadlessShadowMap[];
}

const directLightDirection = (light: LightDescriptor, worldPos: Vec3): Vec3 => {
  if (light.kind === "directional") {
    return vec3Normalize(vec3Sub(light.position, light.target));
  }
  return vec3Normalize(vec3Sub(light.position, worldPos));
};

const projectToShadowUv = (
  worldPos: Vec3,
  normal: Vec3,
  { shadowMap }: HeadlessShadowMap,
): Vec3 => {
  const shifted = vec3Add(worldPos, vec3Scale(normal, shadowMap.normalBias.value));
  const coord = vec3ApplyMat4(shifted, shadowMap.matrix.value);
  return { x: coord.x, y: coord.y, zz: coord.zz + shadowMap.bias.value };
};

const isUnit = EffNumber.between({ minimum: 0, maximum: 1 });

const texelIndex = (coord: number, size: number): number =>
  EffNumber.clamp(Math.floor(coord * size), { minimum: 0, maximum: size - LAST_OFFSET });

const sampleShadowDepthTest = (shadow: HeadlessShadowMap, coord: Vec3): number => {
  if (!isUnit(coord.x) || !isUnit(coord.y) || coord.zz > WHOLE) {
    return WHOLE;
  }
  const row = texelIndex(coord.y, shadow.height);
  const col = texelIndex(coord.x, shadow.width);
  if (coord.zz > (shadow.depthBuf[row * shadow.width + col] ?? WHOLE)) {
    return WHOLE - shadow.shadowMap.intensity.value;
  }
  return WHOLE;
};

const shadowVisibility = (
  frag: FragmentInput,
  shadowMaps: readonly HeadlessShadowMap[],
  slot: number,
): number =>
  EffArray.findFirst(shadowMaps, (map) => map.lightSlot === slot).pipe(
    Option.match({
      onNone: () => WHOLE,
      onSome: (map) =>
        sampleShadowDepthTest(map, projectToShadowUv(frag.worldPos, frag.normal, map)),
    }),
  );

const lightContrib = (
  light: LightDescriptor,
  frag: FragmentInput,
  ctx: Readonly<{
    surface: HeadlessSurface;
    shadowMaps: readonly HeadlessShadowMap[];
    slot: number;
  }>,
): RgbColor => {
  if (isDirectLightKind(light.kind)) {
    const lightDir = directLightDirection(light, frag.worldPos);
    const vis = shadowVisibility(frag, ctx.shadowMaps, ctx.slot);
    const lit = shadeDirect(
      evaluateLightContribution(light, frag.worldPos, lightDir),
      ctx.surface,
      lightDir,
    );
    return { red: lit.red * vis, green: lit.green * vis, blue: lit.blue * vis };
  }
  if (light.kind === "rect-area") {
    return shadeArea(light, frag.worldPos, ctx.surface);
  }
  const irradiance = evaluateLightContribution(light, frag.worldPos, ctx.surface.normal);
  return shadeIndirect(light, irradiance, ctx.surface);
};

const evaluateLitColor = (frag: FragmentInput, baseColor: RgbColor, env: ShadingEnv): RgbColor => {
  const surface: HeadlessSurface = {
    normal: frag.normal,
    viewDir: vec3Normalize(vec3Sub(env.cameraPos, frag.worldPos)),
    material: frag.material,
    baseColor,
  };
  const { emissive, emissiveIntensity } = frag.material;
  let acc: RgbColor = {
    red: emissive.red * emissiveIntensity,
    green: emissive.green * emissiveIntensity,
    blue: emissive.blue * emissiveIntensity,
  };
  const shadowMaps = env.shadowMaps ?? [];
  let slot = 0;
  for (const light of env.lights) {
    acc = addRgb(acc, lightContrib(light, frag, { surface, shadowMaps, slot }));
    if (isDirectLightKind(light.kind)) {
      slot += STEP;
    }
  }
  return acc;
};

const resolveBaseColorAndAlpha = (
  frag: FragmentInput,
): Readonly<{ baseColor: RgbColor; alpha: number }> => {
  if (Option.isNone(frag.albedoTex)) {
    return { baseColor: frag.material.color, alpha: frag.material.opacity };
  }
  const tex = sampleTexture2D(frag.albedoTex.value, frag.uv);
  return {
    baseColor: {
      red: frag.material.color.red * tex.red,
      green: frag.material.color.green * tex.green,
      blue: frag.material.color.blue * tex.blue,
    },
    alpha: frag.material.opacity * tex.alpha,
  };
};

const shadeUtilityKind = (
  frag: FragmentInput,
  alpha: number,
): Option.Option<readonly [number, number, number, number]> => {
  if (frag.material.kind === "normal") {
    return Option.some([
      frag.normal.x * MIDPOINT + MIDPOINT,
      frag.normal.y * MIDPOINT + MIDPOINT,
      frag.normal.zz * MIDPOINT + MIDPOINT,
      alpha,
    ]);
  }
  if (frag.material.kind === "depth") {
    const shade = WHOLE - frag.depth;
    return Option.some([shade, shade, shade, alpha]);
  }
  return Option.none();
};

const resolveLinearRgb = (frag: FragmentInput, baseColor: RgbColor, env: ShadingEnv): RgbColor => {
  if (resolveShadingFeatures(frag.material).model === "unlit") {
    return baseColor;
  }
  return evaluateLitColor(frag, baseColor, env);
};

export const finalizeHeadlessRgba = (
  linearRgb: RgbColor,
  alpha: number,
  spec: Readonly<{ toneMapped: boolean; toneMapping: ToneMappingKind; exposure: number }>,
): readonly [number, number, number, number] => {
  const clampedA = EffNumber.clamp(alpha, { minimum: 0, maximum: 1 });
  if (!spec.toneMapped) {
    return [linearRgb.red, linearRgb.green, linearRgb.blue, clampedA];
  }
  const mapped = applyToneMapping(spec.toneMapping, linearRgb, spec.exposure);
  return [
    linearToSrgb(EffNumber.clamp(mapped.red, { minimum: 0, maximum: 1 })),
    linearToSrgb(EffNumber.clamp(mapped.green, { minimum: 0, maximum: 1 })),
    linearToSrgb(EffNumber.clamp(mapped.blue, { minimum: 0, maximum: 1 })),
    clampedA,
  ];
};

const fogColor = (frag: FragmentInput, color: RgbColor, env: ShadingEnv): RgbColor => {
  if (Option.isNone(env.fog) || !frag.material.fog) {
    return color;
  }
  const { value } = env.fog;
  const amount = evaluateFogFactor(value, -vec3ApplyMat4(frag.worldPos, env.viewMatrix).zz);
  return {
    red: color.red + (value.color.red - color.red) * amount,
    green: color.green + (value.color.green - color.green) * amount,
    blue: color.blue + (value.color.blue - color.blue) * amount,
  };
};

export const shadeFragment = (
  frag: FragmentInput,
  env: ShadingEnv,
): Option.Option<readonly [number, number, number, number]> => {
  const { baseColor, alpha } = resolveBaseColorAndAlpha(frag);
  if (frag.material.alphaTest > NOTHING && alpha < frag.material.alphaTest) {
    return Option.none();
  }
  const util = shadeUtilityKind(frag, alpha);
  if (Option.isSome(util)) {
    return util;
  }
  const fogged = fogColor(frag, resolveLinearRgb(frag, baseColor, env), env);
  return Option.some(
    finalizeHeadlessRgba(fogged, alpha, {
      toneMapped: frag.material.toneMapped,
      toneMapping: env.toneMapping,
      exposure: env.exposure,
    }),
  );
};
