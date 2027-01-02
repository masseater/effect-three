import type { standardMaterial } from "@effect-three/shading/materials";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { MAP_FIELDS, STATE_FIELDS } from "./material-fields.ts";

type Kind = ReturnType<typeof standardMaterial>["kind"];

/** @hime5 effect-three.io.scene-json.material-keys.wire */
const WIRE = ["wireframe", "wireframeLinewidth"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.wire-ends */
const WIRE_ENDS = [...WIRE, "wireframeLinecap", "wireframeLinejoin"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.picture */
const PICTURE = ["color", "map", "alphaMap"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.baked */
const BAKED = ["lightMap", "lightMapIntensity", "aoMap", "aoMapIntensity"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.push */
const PUSH = ["displacementMap", "displacementScale", "displacementBias"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.relief */
const RELIEF = [
  "bumpMap",
  "bumpScale",
  "normalMap",
  "normalMapType",
  "normalScale",
  ...PUSH,
] as const;

/** @hime5 effect-three.io.scene-json.material-keys.glow */
const GLOW = ["emissive", "emissiveIntensity", "emissiveMap"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.mirror */
const MIRROR = [
  "specularMap",
  "envMap",
  "combine",
  "envMapRotation",
  "reflectivity",
  "refractionRatio",
] as const;

/** @hime5 effect-three.io.scene-json.material-keys.lit */
const LIT = [...PICTURE, ...BAKED, ...RELIEF, ...GLOW, ...WIRE_ENDS, "fog"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.lambert */
const LAMBERT = [...LIT, ...MIRROR, "envMapIntensity", "flatShading"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.line */
const LINE = ["color", "map", "linewidth", "linecap", "linejoin", "fog"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.standard */
const STANDARD = [
  ...LIT,
  "roughness",
  "metalness",
  "roughnessMap",
  "metalnessMap",
  "envMap",
  "envMapRotation",
  "envMapIntensity",
  "flatShading",
] as const;

/** @hime5 effect-three.io.scene-json.material-keys.physical */
const PHYSICAL = [
  ...STANDARD,
  "sheen",
  "sheenColor",
  "sheenRoughness",
  "sheenColorMap",
  "sheenRoughnessMap",
  "specularIntensity",
  "specularColor",
  "specularIntensityMap",
  "specularColorMap",
  "clearcoat",
  "clearcoatRoughness",
  "clearcoatMap",
  "clearcoatRoughnessMap",
  "clearcoatNormalMap",
  "clearcoatNormalScale",
  "diffuseRoughness",
  "diffuseRoughnessMap",
  "dispersion",
  "retroreflectivity",
  "iridescence",
  "iridescenceIOR",
  "iridescenceThicknessMinimum",
  "iridescenceThicknessMaximum",
  "iridescenceMap",
  "iridescenceThicknessMap",
  "anisotropy",
  "anisotropyRotation",
  "anisotropyMap",
  "reflectivity",
  "transmission",
  "transmissionMap",
  "thickness",
  "thicknessMap",
  "attenuationDistance",
  "attenuationColor",
] as const;

/** @hime5 effect-three.io.scene-json.material-keys.program */
const PROGRAM = ["linewidth", ...WIRE, "fog"] as const;

/** @hime5 effect-three.io.scene-json.material-keys.by-kind */
const KEYS_BY_KIND: Readonly<Record<Kind, readonly string[]>> = {
  basic: [...PICTURE, ...BAKED, ...MIRROR, ...WIRE_ENDS, "fog"],
  lambert: LAMBERT,
  phong: [...LAMBERT, "specular", "shininess"],
  toon: [...LIT, "gradientMap"],
  normal: [...RELIEF, ...WIRE, "flatShading"],
  depth: ["map", "alphaMap", ...PUSH, "depthPacking", ...WIRE],
  matcap: [...PICTURE, "matcap", ...RELIEF, ...WIRE, "flatShading", "fog"],
  shadow: ["color", "fog"],
  sprite: [...PICTURE, "sizeAttenuation", "rotation", "fog"],
  points: [...PICTURE, "size", "sizeAttenuation", "fog"],
  "line-basic": LINE,
  "line-dashed": [...LINE, "dashSize", "gapSize", "scale"],
  standard: STANDARD,
  physical: PHYSICAL,
  shader: PROGRAM,
  "raw-shader": PROGRAM,
  node: ["fog"],
};

/** @hime5 effect-three.io.scene-json.material-keys.map-companions */
const MAP_COMPANIONS: Readonly<Record<string, string>> = {
  lightMapIntensity: "lightMap",
  aoMapIntensity: "aoMap",
  bumpScale: "bumpMap",
  normalMapType: "normalMap",
  normalScale: "normalMap",
  displacementScale: "displacementMap",
  displacementBias: "displacementMap",
  clearcoatNormalScale: "clearcoatNormalMap",
  combine: "envMap",
};

/** @hime5 effect-three.io.scene-json.material-keys.state */
const STATE_KEYS: ReadonlySet<string> = new Set(EffRecord.keys(STATE_FIELDS));

/** @hime5 effect-three.io.scene-json.material-keys.maps */
const MAP_KEYS: ReadonlySet<string> = new Set(EffRecord.keys(MAP_FIELDS));

export const isWrittenKey =
  (kind: Kind, usedMaps: readonly string[]) =>
  (key: string): boolean => {
    if (STATE_KEYS.has(key)) {
      return true;
    }
    if (!EffArray.contains(key)(KEYS_BY_KIND[kind])) {
      return false;
    }
    const map = Option.getOrElse(EffRecord.get(MAP_COMPANIONS, key), () => key);
    return !MAP_KEYS.has(map) || EffArray.contains(map)(usedMaps);
  };
