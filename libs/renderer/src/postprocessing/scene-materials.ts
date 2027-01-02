import { NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { compileGlsl300, compileWgsl, shaderProgram, vec4Node } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Fiber, Option, Predicate, Record as EffRecord } from "effect";

import type { MaterialInput, RendererHostLike, SceneGraphInput } from "#/types.ts";

/** @hime5 effect-three.post.scene-materials.rgba-tuple */
type RgbaTuple = readonly [number, number, number, number];

const readMatRgba = (raw: unknown): Option.Option<RgbaTuple> => {
  if (!Predicate.isObject(raw) || !Predicate.isObject(raw["color"])) {
    return Option.none();
  }
  const { red, green, blue } = raw["color"];
  const { opacity } = raw;
  if (
    Predicate.isNumber(red) &&
    Predicate.isNumber(green) &&
    Predicate.isNumber(blue) &&
    Predicate.isNumber(opacity)
  ) {
    return Option.some([red, green, blue, opacity]);
  }
  return Option.none();
};

const walkSceneMats = (node: unknown, onMat: (raw: unknown) => void): unknown => {
  if (!Predicate.isObject(node)) {
    return node;
  }
  onMat(node["material"]);
  if (EffArray.isArray(node["children"])) {
    for (const child of node["children"]) {
      walkSceneMats(child, onMat);
    }
  }
  return node;
};

const collectSceneRgbas = (
  scene: SceneGraphInput,
  materials?: Readonly<Record<string, MaterialInput>>,
): readonly RgbaTuple[] => {
  const seen = new Set<unknown>();
  const out: RgbaTuple[] = [];
  const push = (raw: unknown): void => {
    const rgba = readMatRgba(raw);
    if (!seen.has(raw) && Option.isSome(rgba)) {
      seen.add(raw);
      out.push(rgba.value);
    }
  };
  if (Predicate.isNotUndefined(materials)) {
    for (const mat of EffRecord.values(materials)) {
      push(mat);
    }
  }
  walkSceneMats(scene, push);
  if (out.length === NO_ITEMS) {
    out.push([WHOLE, WHOLE, WHOLE, WHOLE]);
  }
  return out;
};

const emitSceneMatShader = (rgba: RgbaTuple, isGlsl: boolean): string => {
  const [red, green, blue, alpha] = rgba;
  const prog = shaderProgram("fragment", vec4Node(red, green, { zz: blue, ww: alpha }), {
    varyings: [{ name: "vUv", type: "vec2", location: 0 }],
  });
  if (isGlsl) {
    return compileGlsl300(prog);
  }
  return compileWgsl(prog);
};

export const compilePassSceneMaterials = Effect.fn(function* compilePassSceneMaterials(
  renderer: RendererHostLike,
  scene: SceneGraphInput,
  materials?: Readonly<Record<string, MaterialInput>>,
): Effect.fn.Return<number> {
  const rgbas = collectSceneRgbas(scene, materials);
  const isGlsl = renderer.backend === "webgl2";
  for (const rgba of rgbas) {
    const fiber = yield* renderer.compileAsync(emitSceneMatShader(rgba, isGlsl));
    yield* Fiber.join(fiber);
  }
  return rgbas.length;
});
