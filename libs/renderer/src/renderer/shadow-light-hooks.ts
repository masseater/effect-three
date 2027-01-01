import { FIVE, HALF, ONE, ZERO } from "@effect-three/core/numbers";
import {
  tslClamp,
  tslDot,
  tslFloat,
  tslLength,
  tslLightPosition,
  tslLightShadowMatrix,
  tslMax,
  tslMin,
  tslNormalWorldGeometry,
  tslPositionWorld,
  tslSelect,
  tslTexture,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate } from "effect";

import type { CustomPointLightHandle, LightInput, TslHookInput } from "#/types.ts";

import { compileHookInput } from "./material-tsl-hooks.ts";
import { MAX_SCENE_LIGHTS } from "./scene-lights.ts";
import type { ShadowPassEntry } from "./shadow-pass.ts";
import { DEFAULT_SHADOW_BIAS } from "./webgpu-pack.ts";

export { computeMaterialHooksKey } from "./material-tsl-aliases.ts";
export { shadingVariantKey } from "./shading-features.ts";

/** @hime5 effect-three.renderer.shadow-light-hooks.min-clip-w */
const MIN_CLIP_W = 1e-6;

/** @hime5 effect-three.renderer.shadow-light-hooks.custom-light-entry */
export interface CustomLightNodeEntry {
  readonly slot: number;
  readonly node: TslHookInput;
}

type TslInputParam = NonNullable<Parameters<typeof tslFloat>[0]>;
type TslExprValue = Extract<TslInputParam, { readonly ast: unknown }>;
type TslFloatExpr = ReturnType<typeof tslFloat>;
type TslVec3Expr = ReturnType<typeof tslVec3>;

const isTslExprValue = (val: unknown): val is TslExprValue =>
  Predicate.isObject(val) &&
  "ast" in val &&
  "type" in val &&
  Predicate.isString(val["type"]) &&
  Predicate.isObject(val["ast"]);

const toFloatExpr = (hook: TslHookInput): Option.Option<TslFloatExpr> => {
  if (!isTslExprValue(hook)) {
    return Option.none();
  }
  if (hook.type === "bool") {
    return Option.some(tslFloat(tslSelect(hook, ONE, ZERO)));
  }
  if (hook.type === "vec2" || hook.type === "vec3" || hook.type === "vec4") {
    return Option.some(tslFloat(tslLength(hook)));
  }
  return Option.some(tslFloat(hook));
};

const toVec3Expr = (hook: TslHookInput): Option.Option<TslVec3Expr> => {
  if (!isTslExprValue(hook)) {
    return Option.none();
  }
  return Option.some(tslVec3(hook));
};

const pickNonZero = (primary: number, fallback: number): number => {
  if (primary !== ZERO) {
    return primary;
  }
  return fallback;
};

export const resolveEffectiveShadowBias = (entry: ShadowPassEntry): number => {
  if (entry.bias > ZERO) {
    return entry.bias;
  }
  if (entry.depthBiasLift > ZERO) {
    return entry.depthBiasLift;
  }
  return DEFAULT_SHADOW_BIAS;
};

const entryHasCustomShadowSpec = (entry: ShadowPassEntry): boolean =>
  Predicate.isNotUndefined(entry.setupShadowCoord) ||
  Predicate.isNotUndefined(entry.setupShadowFilter) ||
  entry.normalOffsetSwell !== ZERO ||
  entry.normalBias !== ZERO ||
  entry.softness > ZERO;

const resolveCasterWorldPos = (entry: ShadowPassEntry): TslVec3Expr => {
  const swell = pickNonZero(entry.normalOffsetSwell, entry.normalBias);
  const basePos = tslPositionWorld();
  if (swell === ZERO) {
    return basePos;
  }
  const offset = tslNormalWorldGeometry().mul(swell);
  return tslVec3(basePos.add(offset));
};

const resolveCasterMatrixNode = (
  entry: ShadowPassEntry,
): ReturnType<typeof tslLightShadowMatrix> => {
  if (Predicate.isNotUndefined(entry.caster)) {
    return tslLightShadowMatrix(entry.caster);
  }
  return tslLightShadowMatrix();
};

const mapNdcToShadowCoord = (entry: ShadowPassEntry, ndc: TslVec3Expr): TslVec3Expr => {
  const uvX = ndc.x.mul(HALF).add(HALF);
  const bias = resolveEffectiveShadowBias(entry);
  if (entry.shadowCamera.depthMode === "webgpu-zero-to-one") {
    const uvY = tslFloat(HALF).sub(ndc.y.mul(HALF));
    return tslVec3(uvX, uvY, ndc.zz.sub(bias));
  }
  const uvY = ndc.y.mul(HALF).add(HALF);
  const glDepth = ndc.zz.mul(HALF).add(HALF);
  return tslVec3(uvX, uvY, glDepth.sub(bias));
};

const buildDefaultShadowCoord = (entry: ShadowPassEntry): TslVec3Expr => {
  const worldPos = resolveCasterWorldPos(entry);
  const lightMat = resolveCasterMatrixNode(entry);
  const clip = lightMat.mul(tslVec4(worldPos, ONE));
  const safeW = tslMax(clip.ww, MIN_CLIP_W);
  const ndc = tslVec3(clip.xyz.div(safeW));
  return mapNdcToShadowCoord(entry, ndc);
};

const sampleShadowTap = (
  depthTex: unknown,
  uvExpr: TslInputParam,
  refDepth: TslInputParam,
): TslFloatExpr => {
  const clampedUv = tslClamp(uvExpr, ZERO, ONE);
  return tslFloat(tslTexture(depthTex, clampedUv).compare(refDepth));
};

const samplePcfCorners = (
  depthTex: unknown,
  coord: TslVec3Expr,
  spec: Readonly<{ stepX: number; stepY: number; refDepth: TslInputParam }>,
): TslFloatExpr => {
  const t1 = sampleShadowTap(
    depthTex,
    coord.xy.add(tslVec2(spec.stepX, spec.stepY)),
    spec.refDepth,
  );
  const t2 = sampleShadowTap(
    depthTex,
    coord.xy.add(tslVec2(-spec.stepX, spec.stepY)),
    spec.refDepth,
  );
  const t3 = sampleShadowTap(
    depthTex,
    coord.xy.add(tslVec2(spec.stepX, -spec.stepY)),
    spec.refDepth,
  );
  const t4 = sampleShadowTap(
    depthTex,
    coord.xy.add(tslVec2(-spec.stepX, -spec.stepY)),
    spec.refDepth,
  );
  return tslFloat(t1.add(t2).add(t3).add(t4));
};

const sampleCasterDepth = (
  entry: ShadowPassEntry,
  depthTex: unknown,
  coord: TslVec3Expr,
): TslFloatExpr => {
  const refDepth = tslClamp(coord.zz, ZERO, ONE);
  const center = sampleShadowTap(depthTex, coord.xy, refDepth);
  if (entry.softness <= ZERO) {
    return center;
  }
  const stepX = entry.softness / Math.max(ONE, entry.mapWidth);
  const stepY = entry.softness / Math.max(ONE, entry.mapHeight);
  const corners = samplePcfCorners(depthTex, coord, { stepX, stepY, refDepth });
  return tslFloat(center.add(corners).div(FIVE));
};

const guardShadowBounds = (coord: TslVec3Expr, sampled: TslFloatExpr): TslFloatExpr => {
  const inX = coord.x.greaterThanEqual(ZERO).and(coord.x.lessThanEqual(ONE));
  const inY = coord.y.greaterThanEqual(ZERO).and(coord.y.lessThanEqual(ONE));
  const inZ = coord.zz.greaterThanEqual(ZERO).and(coord.zz.lessThanEqual(ONE));
  const inside = inX.and(inY).and(inZ);
  return tslFloat(tslSelect(inside, sampled, ONE));
};

const buildCasterShadowNode = (entry: ShadowPassEntry): Option.Option<TslHookInput> => {
  if (Option.isNone(entry.renderTarget.depthTexture)) {
    return Option.none();
  }
  const depthTex = entry.renderTarget.depthTexture.value;
  let coordHook: TslHookInput = buildDefaultShadowCoord(entry);
  if (Predicate.isNotUndefined(entry.setupShadowCoord)) {
    coordHook = entry.setupShadowCoord();
  }
  if (Predicate.isNotUndefined(entry.setupShadowFilter)) {
    return Option.some(entry.setupShadowFilter({ shadowCoord: coordHook, depthTexture: depthTex }));
  }
  return toVec3Expr(coordHook).pipe(
    Option.map((coord) => guardShadowBounds(coord, sampleCasterDepth(entry, depthTex, coord))),
  );
};

const collectFloatHooks = (hooks: readonly TslHookInput[]): readonly TslFloatExpr[] => {
  const out: TslFloatExpr[] = [];
  for (const hook of hooks) {
    const asFloat = toFloatExpr(hook);
    if (Option.isSome(asFloat)) {
      out.push(asFloat.value);
    }
  }
  return out;
};

const foldMinFloats = (floats: readonly TslFloatExpr[]): Option.Option<TslFloatExpr> => {
  let acc = floats[ZERO];
  if (Predicate.isUndefined(acc)) {
    return Option.none();
  }
  for (let idx = ONE; idx < floats.length; idx += ONE) {
    const next = floats[idx];
    if (Predicate.isNotUndefined(next)) {
      acc = tslFloat(tslMin(acc, next));
    }
  }
  return Option.some(acc);
};

const combineShadowHooks = (hooks: readonly TslHookInput[]): Option.Option<TslHookInput> => {
  const first = hooks[ZERO];
  if (Predicate.isUndefined(first)) {
    return Option.none();
  }
  if (hooks.length === ONE) {
    return Option.some(first);
  }
  return Option.orElse(foldMinFloats(collectFloatHooks(hooks)), () => Option.some(first));
};

const collectExplicitShadowNodes = (
  entries: readonly ShadowPassEntry[],
): readonly TslHookInput[] => {
  const explicit: TslHookInput[] = [];
  for (const entry of entries) {
    if (Option.isSome(entry.customShadowNode)) {
      explicit.push(entry.customShadowNode.value);
    }
  }
  return explicit;
};

const collectBuiltShadowNodes = (entries: readonly ShadowPassEntry[]): readonly TslHookInput[] => {
  const built: TslHookInput[] = [];
  for (const entry of entries) {
    const nodeOpt = buildCasterShadowNode(entry);
    if (Option.isSome(nodeOpt)) {
      built.push(nodeOpt.value);
    }
  }
  return built;
};

export const resolveCombinedShadowNode = (
  entries: readonly ShadowPassEntry[],
): Option.Option<TslHookInput> => {
  if (entries.length === ZERO) {
    return Option.none();
  }
  const explicit = collectExplicitShadowNodes(entries);
  if (explicit.length > ZERO) {
    return combineShadowHooks(explicit);
  }
  const only = entries[ZERO];
  if (entries.length === ONE && Predicate.isNotUndefined(only) && !entryHasCustomShadowSpec(only)) {
    return Option.none();
  }
  return combineShadowHooks(collectBuiltShadowNodes(entries));
};

const isCustomPointLightHandle = (light: LightInput): light is CustomPointLightHandle =>
  "rangeSquared" in light && "setupLight" in light;

const isDirectLightKind = (kind: LightInput["kind"]): boolean =>
  kind === "directional" || kind === "point" || kind === "spot";

const hasCustomPointHooks = (light: CustomPointLightHandle): boolean =>
  Predicate.isNotUndefined(light.rangeNode) ||
  Predicate.isNotUndefined(light.attenuationNode) ||
  Predicate.isNotUndefined(light.setupLight) ||
  Predicate.isNotUndefined(light.lightNode);

const optionalHookToFloat = (hook: TslHookInput | undefined): Option.Option<TslFloatExpr> => {
  if (Predicate.isUndefined(hook)) {
    return Option.none();
  }
  return toFloatExpr(hook);
};

const buildRangeCullFactor = (
  rangeNode: TslHookInput | undefined,
  lightVec: TslInputParam,
): Option.Option<TslFloatExpr> =>
  optionalHookToFloat(rangeNode).pipe(
    Option.map((rangeSq) => {
      const distSq = tslDot(lightVec, lightVec);
      const inRange = rangeSq.greaterThan(ZERO).and(distSq.lessThan(rangeSq));
      return tslFloat(tslSelect(inRange, ONE, ZERO));
    }),
  );

const buildSetupLightFactor = (
  light: CustomPointLightHandle,
  lightVec: TslHookInput,
): Option.Option<TslFloatExpr> => {
  if (Predicate.isUndefined(light.setupLight)) {
    return Option.none();
  }
  return optionalHookToFloat(light.setupLight({ lightVector: lightVec }));
};

const foldMulFloats = (factors: readonly TslFloatExpr[]): Option.Option<TslFloatExpr> => {
  let acc = factors[ZERO];
  if (Predicate.isUndefined(acc)) {
    return Option.none();
  }
  for (let idx = ONE; idx < factors.length; idx += ONE) {
    const next = factors[idx];
    if (Predicate.isNotUndefined(next)) {
      acc = tslFloat(acc.mul(next));
    }
  }
  return Option.some(acc);
};

const buildCustomPointLightFactor = (
  light: CustomPointLightHandle,
): Option.Option<TslHookInput> => {
  if (!hasCustomPointHooks(light)) {
    return Option.none();
  }
  const lightVec = tslLightPosition(light).sub(tslPositionWorld());
  const candidates = [
    buildRangeCullFactor(light.rangeNode, lightVec),
    optionalHookToFloat(light.attenuationNode),
    buildSetupLightFactor(light, lightVec),
    optionalHookToFloat(light.lightNode),
  ];
  const factors = EffArray.getSomes(candidates);
  return foldMulFloats(factors);
};

const customEntryForDirectLight = (
  light: LightInput,
  slot: number,
): Option.Option<CustomLightNodeEntry> => {
  if (!isCustomPointLightHandle(light) || light.disposed) {
    return Option.none();
  }
  return buildCustomPointLightFactor(light).pipe(Option.map((node) => ({ slot, node })));
};

export const collectCustomLightNodes = (
  lights: readonly LightInput[] | undefined,
): readonly CustomLightNodeEntry[] => {
  const out: CustomLightNodeEntry[] = [];
  let slot = ZERO;
  for (const light of lights ?? []) {
    if (isDirectLightKind(light.kind) && slot < MAX_SCENE_LIGHTS) {
      const entry = customEntryForDirectLight(light, slot);
      if (Option.isSome(entry)) {
        out.push(entry.value);
      }
      slot += ONE;
    }
  }
  return out;
};

export const serializeShadowNodeKey = (node: TslHookInput | undefined): string => {
  const compiled = compileHookInput(Option.fromUndefinedOr(node), "wgsl");
  if (Option.isNone(compiled)) {
    return "";
  }
  return `${EffArray.join(compiled.value.statements, ";")}:${compiled.value.code}`;
};

export const serializeCustomLightNodesKey = (
  nodes: readonly CustomLightNodeEntry[] | undefined,
): string => {
  if (Predicate.isUndefined(nodes) || nodes.length === ZERO) {
    return "";
  }
  const parts: string[] = [];
  for (const item of nodes) {
    parts.push(`${String(item.slot)}=${serializeShadowNodeKey(item.node)}`);
  }
  return EffArray.join(parts, "|");
};
