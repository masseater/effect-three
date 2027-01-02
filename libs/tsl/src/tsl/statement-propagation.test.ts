import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";

import {
  lookupTslResource,
  tslFloat,
  tslFn,
  tslIVec2,
  tslIf,
  tslLightPosition,
  tslLightShadowMatrix,
  tslMix,
  tslOnObjectUpdate,
  tslSample,
  tslTextureLoad,
  tslTextureSize,
  tslVec3,
  tslVec4,
} from "./index.ts";

/** @hime5 effect-three.test.stmt-prop.nums */
const PROBE = { zero: 0, one: 1, two: 2, half: 0.5, quarter: 0.25 } as const;

/** @hime5 effect-three.test.stmt-prop.authority */
const AUTHORITY =
  "Top-level TSL composition preserves statements and onObjectUpdates, registers tslTextureLoad/tslTextureSize resources with WeakMap identity, and sanitizes keyed light identifiers.";

const verifyTopLevelStatementPropagation = (): boolean => {
  const hits = { count: PROBE.zero };
  const baseFn = tslFn(() => {
    tslOnObjectUpdate(() => {
      hits.count += PROBE.one;
    });
    const acc = tslFloat(PROBE.quarter).toVar();
    tslIf(acc.lessThan(PROBE.half), () => {
      acc.assign(tslFloat(PROBE.one));
    });
    return tslVec3(acc, acc, acc);
  });
  const mixed = tslMix(
    baseFn().mul(PROBE.half).add(PROBE.quarter).xyz,
    tslVec3(PROBE.one, PROBE.one, PROBE.one),
    PROBE.half,
  );
  const composed = tslVec4(mixed, PROBE.one);
  const sampler = tslSample((uv) =>
    tslVec4(baseFn().add(tslVec3(uv.x, uv.y, PROBE.zero)), PROBE.one),
  );
  const sampled = sampler.sample(tslVec4(PROBE.half, PROBE.half, PROBE.zero, PROBE.one).xy);
  const hasComposedStmts =
    Predicate.isNotUndefined(composed.statements) && composed.statements.length >= PROBE.two;
  const hasComposedUpdates =
    Predicate.isNotUndefined(composed.onObjectUpdates) &&
    composed.onObjectUpdates.length === PROBE.one;
  const hasSampledStmts =
    Predicate.isNotUndefined(sampled.statements) && sampled.statements.length >= PROBE.two;
  return hasComposedStmts && hasComposedUpdates && hasSampledStmts;
};

const extractTexNameAndTarget = (
  ast: object,
): Option.Option<Readonly<{ name: string; target: unknown }>> =>
  lookupTslResource(ast).pipe(
    Option.flatMap((meta) => {
      if (meta.kind === "texture") {
        return Option.some({ name: meta.name, target: meta.getTexture() });
      }
      return Option.none();
    }),
  );

const verifyTextureLoadAndSizeIdentity = (): boolean => {
  const texA = { id: "data-texture", kind: "data" };
  const texB = { id: "data-texture", kind: "data" };
  const loadA = extractTexNameAndTarget(tslTextureLoad(texA, tslIVec2(PROBE.zero, PROBE.zero)).ast);
  const sizeA = extractTexNameAndTarget(tslTextureSize(texA).ast);
  const loadB = extractTexNameAndTarget(tslTextureLoad(texB, tslIVec2(PROBE.one, PROBE.zero)).ast);
  if (Option.isNone(loadA) || Option.isNone(sizeA) || Option.isNone(loadB)) {
    return false;
  }
  return (
    loadA.value.name === sizeA.value.name &&
    loadA.value.name !== loadB.value.name &&
    loadA.value.target === texA &&
    loadB.value.target === texB
  );
};

const readBuiltinKey = (ast: Readonly<{ op: string; key?: string }>): string => {
  if (ast.op === "builtin" && Predicate.isString(ast.key)) {
    return ast.key;
  }
  return "";
};

const hasLightResource = (ast: object, expected: object): boolean =>
  Option.exists(lookupTslResource(ast), (meta) => meta.kind === "light" && meta.light === expected);

const noHyphensInKeys = (keys: readonly string[]): boolean => {
  for (const key of keys) {
    if (key === "" || EffString.includes("-")(key)) {
      return false;
    }
  }
  return true;
};

const verifySanitizedUniqueLightKeys = (): boolean => {
  const lightA = {
    id: "custom-point-light",
    position: { x: PROBE.one, y: PROBE.zero, zz: PROBE.zero },
  };
  const lightB = {
    id: "custom-point-light",
    position: { x: PROBE.two, y: PROBE.zero, zz: PROBE.zero },
  };
  const caster = { id: "directional-shadow-caster" };
  const posA1 = tslLightPosition(lightA);
  const keyA1 = readBuiltinKey(posA1.ast);
  const keyB = readBuiltinKey(tslLightPosition(lightB).ast);
  const matC = tslLightShadowMatrix(caster);
  const keyC = readBuiltinKey(matC.ast);
  return (
    noHyphensInKeys([keyA1, keyB, keyC]) &&
    keyA1 === readBuiltinKey(tslLightPosition(lightA).ast) &&
    keyA1 !== keyB &&
    hasLightResource(posA1.ast, lightA) &&
    hasLightResource(matC.ast, caster)
  );
};

const checkObs = (
  observations: readonly Observation[],
  key: string,
  expectedVal: boolean,
): Verdict => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      if (item.value === expectedVal) {
        return pass;
      }
      return Option.getOrElse(
        Option.fromUndefinedOr(differs(key, key, item.value, expectedVal)),
        () => pass,
      );
    }
  }
  return Option.getOrElse(
    Option.fromUndefinedOr(differs(key, key, false, expectedVal)),
    () => pass,
  );
};

oracleProperty({
  id: "effect-three.tsl.statement-propagation-and-resource-identity",
  owns: [
    "src/tsl/scope-state.ts#attachExprDeps",
    "src/tsl/resources/texture-names.ts#resolveTextureName",
    "src/tsl/resources/light-key.ts#resolveLightKey",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "Top-level TSL composition, texture load/size WeakMap identity, and sanitized light keys.",
  },
  histories: {
    enumerated: [{ caseId: "tsl-031-regressions" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("stmtProp", verifyTopLevelStatementPropagation());
    observe("texIdentity", verifyTextureLoadAndSizeIdentity());
    observe("lightKeys", verifySanitizedUniqueLightKeys());
  },
  check: (_plan, observations, expected) => {
    for (const key of ["stmtProp", "texIdentity", "lightKeys"] as const) {
      const verdict = checkObs(observations, key, expected.ok);
      if (verdict !== pass) {
        return verdict;
      }
    }
    return pass;
  },
});
