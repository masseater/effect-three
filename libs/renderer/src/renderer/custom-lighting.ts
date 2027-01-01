import { ZERO } from "@effect-three/core/numbers";
import {
  tslAmbientOcclusion,
  tslFn,
  tslIrradiance,
  tslLightColor,
  tslLightDirection,
  tslLightShadow,
  tslOutgoingLight,
  tslUnshadowedLightColor,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate } from "effect";

import type { LightingModel, MaterialDescriptor, TslHookInput } from "#/types.ts";

import { compileHookInput } from "./material-tsl-hooks.ts";
import type { ShadingEmitter } from "./shading-dialect.ts";

type DirectInput = Parameters<LightingModel["direct"]>[0];

type ReflectedLight = ReturnType<LightingModel["direct"]>;

/** @hime5 effect-three.renderer.custom-lighting.plan */
interface LightingPlan {
  readonly direct: readonly (readonly [string, ReflectedLight])[];
  readonly indirect: ReflectedLight;
  readonly finish: TslHookInput;
}

/** @hime5 effect-three.renderer.custom-lighting.point-test */
const POINT_TEST = "posType.w < 2.5";

/** @hime5 effect-three.renderer.custom-lighting.kind-tests */
const KIND_TESTS: readonly (readonly [DirectInput["lightKind"], string])[] = [
  ["directional", "posType.w < 1.5"],
  ["point", POINT_TEST],
  ["spot", "posType.w >= 2.5"],
];

/** @hime5 effect-three.renderer.custom-lighting.plans */
const PLANS = new WeakMap<LightingModel, LightingPlan>();

const captureReflected = (reflect: () => ReflectedLight): ReflectedLight => {
  let reflected: ReflectedLight = {};
  const captured = tslFn(() => {
    reflected = reflect();
    return reflected.diffuse ?? tslVec3(ZERO);
  })();
  return { ...reflected, diffuse: captured };
};

const planLighting = (model: LightingModel): LightingPlan => {
  const direct: (readonly [string, ReflectedLight])[] = [];
  for (const [lightKind, test] of KIND_TESTS) {
    const input: DirectInput = {
      lightKind,
      lightDirection: tslLightDirection(),
      lightColor: tslLightColor(),
      unshadowedLightColor: tslUnshadowedLightColor(),
      lightShadow: tslLightShadow(),
    };
    direct.push([test, captureReflected(() => model.direct(input))]);
  }
  const irradiance = tslIrradiance();
  const ambientOcclusion = tslAmbientOcclusion();
  return {
    direct,
    indirect: captureReflected(() => model.indirect({ irradiance, ambientOcclusion })),
    finish: tslFn(() => model.finish({ outgoingLight: tslOutgoingLight() }))(),
  };
};

const readPlan = (material: MaterialDescriptor): Option.Option<LightingPlan> =>
  material.hooks.lightingModel.pipe(
    Option.map((model) => PLANS.getOrInsertComputed(model, () => planLighting(model))),
  );

const reflectedNodes = (reflected: ReflectedLight): readonly TslHookInput[] => {
  const nodes: TslHookInput[] = [];
  for (const node of [reflected.diffuse, reflected.specular]) {
    if (Predicate.isNotUndefined(node)) {
      nodes.push(node);
    }
  }
  return nodes;
};

export const lightingModelNodes = (
  material: MaterialDescriptor,
): readonly Option.Option<TslHookInput>[] => {
  const plan = readPlan(material);
  if (Option.isNone(plan)) {
    return [];
  }
  const nodes: TslHookInput[] = [];
  for (const [, reflected] of plan.value.direct) {
    nodes.push(...reflectedNodes(reflected));
  }
  nodes.push(...reflectedNodes(plan.value.indirect), plan.value.finish);
  return EffArray.map((node: TslHookInput) => Option.some(node))(nodes);
};

const accumulateLines = (
  emit: ShadingEmitter,
  reflected: ReflectedLight,
  targets: Readonly<{ diffuse: string; specular: string }>,
): readonly string[] => {
  const lines: string[] = [];
  for (const [node, target] of [
    [reflected.diffuse, targets.diffuse],
    [reflected.specular, targets.specular],
  ] as const) {
    const compiled = compileHookInput(Option.fromUndefinedOr(node), emit.dialect);
    if (Option.isSome(compiled)) {
      lines.push(...compiled.value.statements, `  ${target} = ${target} + ${compiled.value.code};`);
    }
  }
  return lines;
};

const withinReach = (
  lines: readonly string[],
  spec: Readonly<{ test: string; skipsUnlitPoints: boolean }>,
): readonly string[] => {
  if (spec.skipsUnlitPoints && spec.test === POINT_TEST) {
    return ["      if (atten > 0.0) {", ...lines, "      }"];
  }
  return lines;
};

const directLines = (
  emit: ShadingEmitter,
  plan: LightingPlan,
  skipsUnlitPoints: boolean,
): readonly string[] => {
  const lines: string[] = [
    emit.constant(
      "vec3",
      "tsl_lightDirection",
      `normalize((${emit.inputs.viewMatrix} * ${emit.vec4}(lightDir, 0.0)).xyz)`,
    ),
    emit.constant("vec3", "tsl_lightColor", "lightColor"),
    emit.constant("vec3", "tsl_unshadowedLightColor", "colorInt.xyz * atten"),
    emit.constant("float", "tsl_lightShadow", "lightShadow"),
  ];
  let opener = "    if";
  for (const [test, reflected] of plan.direct) {
    const body = accumulateLines(emit, reflected, {
      diffuse: "directDiffuse",
      specular: "directSpecular",
    });
    lines.push(`${opener} (${test}) {`, ...withinReach(body, { test, skipsUnlitPoints }));
    opener = "    } else if";
  }
  return [...lines, "    }"];
};

const settleLines = (emit: ShadingEmitter, plan: LightingPlan): readonly string[] => {
  const targets = { diffuse: "indirectDiffuse", specular: "indirectSpecular" };
  const finish = compileHookInput(Option.some(plan.finish), emit.dialect);
  const statements = Option.match(finish, { onNone: () => [], onSome: (hook) => hook.statements });
  const outgoing = Option.match(finish, {
    onNone: () => "tsl_outgoingLight",
    onSome: (hook) => hook.code,
  });
  return [
    emit.constant("vec3", "tsl_irradiance", "irradiance"),
    emit.constant("float", "tsl_ambientOcclusion", "aoFactor"),
    emit.mutable("vec3", "indirectDiffuse", `${emit.vec3}(0.0)`),
    emit.mutable("vec3", "indirectSpecular", `${emit.vec3}(0.0)`),
    ...accumulateLines(emit, plan.indirect, targets),
    emit.constant(
      "vec3",
      "tsl_outgoingLight",
      "directDiffuse + indirectDiffuse + directSpecular + indirectSpecular",
    ),
    ...statements,
    emit.mutable("vec3", "litColor", `${outgoing} + emissiveCol`),
  ];
};

/** @hime5 effect-three.renderer.custom-lighting.lines */
export interface CustomLightingLines {
  readonly direct: readonly string[];
  readonly settle: readonly string[];
}

export const customLightingLines = (
  emit: ShadingEmitter,
  material: MaterialDescriptor,
  skipsUnlitPoints: boolean,
): CustomLightingLines =>
  readPlan(material).pipe(
    Option.map((plan) => ({
      direct: directLines(emit, plan, skipsUnlitPoints),
      settle: settleLines(emit, plan),
    })),
    Option.getOrElse((): CustomLightingLines => ({ direct: [], settle: [] })),
  );
