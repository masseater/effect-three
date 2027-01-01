import type { ShadingEmitter, ShadingFunctionSpec } from "./shading-dialect.ts";
import type { ShadingFeatures } from "./shading-features.ts";

const sheenLobeFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "sheenLobe",
  returns: "float",
  params: [
    ["rough", "float"],
    ["dotNl", "float"],
    ["dotNv", "float"],
    ["dotNh", "float"],
  ],
  body: [
    emit.constant("float", "invAlpha", "1.0 / (rough * rough)"),
    emit.constant("float", "sin2h", "max(1.0 - dotNh * dotNh, 0.0078125)"),
    emit.constant("float", "dist", "(2.0 + invAlpha) * pow(sin2h, invAlpha * 0.5) * 0.5 * INV_PI"),
    "  return dist * clamp(1.0 / (4.0 * (dotNl + dotNv - dotNl * dotNv)), 0.0, 1.0);",
  ],
});

const sheenAlbedoFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "sheenAlbedo",
  returns: "float",
  params: [
    ["dotNv", "float"],
    ["rough", "float"],
  ],
  body: [
    emit.constant("float", "r2", "rough * rough"),
    emit.constant("float", "rInv", "1.0 / (rough + 0.1)"),
    emit.constant("float", "slope", "-1.9362 + rough * 1.0678 + r2 * 0.4573 - rInv * 0.8469"),
    emit.constant("float", "offset", "-0.6014 + rough * 0.5538 - r2 * 0.4670 - rInv * 0.1255"),
    "  return clamp(exp(slope * dotNv + offset), 0.0, 1.0);",
  ],
});

const sheenFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  sheenLobeFunction(emit),
  sheenAlbedoFunction(emit),
];

const anisotropyFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  {
    name: "ggxAnisotropicLobe",
    returns: "float",
    params: [
      ["rough", "float"],
      ["alphaTangent", "float"],
      ["lightTbn", "vec3"],
      ["viewTbn", "vec3"],
      ["halfTbn", "vec3"],
    ],
    body: [
      emit.constant("float", "alphaB", "max(rough, 0.045) * max(rough, 0.045)"),
      emit.constant("float", "alphaT", "max(alphaTangent, alphaB)"),
      emit.constant("float", "dotNl", "clamp(lightTbn.z, 0.0, 1.0)"),
      emit.constant("float", "dotNv", "clamp(viewTbn.z, 0.0, 1.0)"),
      emit.constant("float", "dotNh", "clamp(halfTbn.z, 0.0, 1.0)"),
      emit.constant(
        "float",
        "gv",
        `dotNl * length(${emit.vec3}(alphaT * viewTbn.x, alphaB * viewTbn.y, dotNv))`,
      ),
      emit.constant(
        "float",
        "gl",
        `dotNv * length(${emit.vec3}(alphaT * lightTbn.x, alphaB * lightTbn.y, dotNl))`,
      ),
      emit.constant("float", "a2", "alphaT * alphaB"),
      emit.constant(
        "vec3",
        "stretched",
        `${emit.vec3}(alphaB * halfTbn.x, alphaT * halfTbn.y, a2 * dotNh)`,
      ),
      emit.constant("float", "w2", "a2 / dot(stretched, stretched)"),
      "  return (0.5 / max(gv + gl, 1e-6)) * a2 * w2 * w2 * INV_PI;",
    ],
  },
];

const fonAlbedoFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "fonAlbedo",
  returns: "float",
  params: [
    ["mu", "float"],
    ["rough", "float"],
    ["coefA", "float"],
  ],
  body: [
    emit.constant("float", "mc", "1.0 - mu"),
    emit.constant(
      "float",
      "gOverPi",
      "mc * (mc * (mc * (mc * 0.0714429953 - 0.332181442) + 0.491881867) + 0.0571085289)",
    ),
    "  return coefA * (rough * gOverPi + 1.0);",
  ],
});

const eonMultiAlbedoFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "eonMultiAlbedo",
  returns: "vec3",
  params: [
    ["rho", "vec3"],
    ["averageAlbedo", "float"],
  ],
  body: [
    `  return rho * rho * averageAlbedo / max(${emit.vec3}(1.0) - rho * (1.0 - averageAlbedo), ${emit.vec3}(1e-7));`,
  ],
});

const brdfEonFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "brdfEon",
  returns: "vec3",
  params: [
    ["albedo", "vec3"],
    ["rough", "float"],
    ["dotNl", "float"],
    ["dotNv", "float"],
    ["dotLv", "float"],
  ],
  body: [
    emit.constant("vec3", "rho", `clamp(albedo, ${emit.vec3}(0.0), ${emit.vec3}(1.0))`),
    emit.constant("float", "ss", "dotLv - dotNl * dotNv"),
    emit.constant(
      "float",
      "sOverT",
      emit.select("ss > 0.0", "ss / max(max(dotNl, dotNv), 1e-7)", "ss"),
    ),
    emit.constant("float", "coefA", "1.0 / (rough * FON_A + 1.0)"),
    emit.constant("float", "avg", "coefA * (rough * FON_AVERAGE + 1.0)"),
    emit.constant("float", "missV", "max(1.0 - fonAlbedo(dotNv, rough, coefA), 1e-7)"),
    emit.constant("float", "missL", "max(1.0 - fonAlbedo(dotNl, rough, coefA), 1e-7)"),
    emit.constant(
      "vec3",
      "multi",
      "eonMultiAlbedo(rho, avg) * (missV * missL / max(1.0 - avg, 1e-7))",
    ),
    "  return (rho * (coefA * (rough * sOverT + 1.0)) + multi) * INV_PI;",
  ],
});

const eonAlbedoFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "eonAlbedo",
  returns: "vec3",
  params: [
    ["albedo", "vec3"],
    ["rough", "float"],
    ["dotNv", "float"],
  ],
  body: [
    emit.constant("vec3", "rho", `clamp(albedo, ${emit.vec3}(0.0), ${emit.vec3}(1.0))`),
    emit.constant("float", "coefA", "1.0 / (rough * FON_A + 1.0)"),
    emit.constant("float", "directional", "fonAlbedo(dotNv, rough, coefA)"),
    emit.constant("float", "avg", "coefA * (rough * FON_AVERAGE + 1.0)"),
    "  return rho * directional + eonMultiAlbedo(rho, avg) * (1.0 - directional);",
  ],
});

const eonFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  fonAlbedoFunction(emit),
  eonMultiAlbedoFunction(emit),
  brdfEonFunction(emit),
  eonAlbedoFunction(emit),
];

const filmSensitivityFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "filmSensitivity",
  returns: "vec3",
  params: [
    ["opd", "float"],
    ["shift", "vec3"],
  ],
  body: [
    emit.constant("float", "phase", "opd * 6.283185307179586e-9"),
    emit.constant("float", "phase2", "phase * phase"),
    emit.constant("vec3", "amplitude", `${emit.vec3}(5.4856e-13, 4.4201e-13, 5.2481e-13)`),
    emit.constant("vec3", "pos", `${emit.vec3}(1.6810e+06, 1.7953e+06, 2.2084e+06)`),
    emit.constant("vec3", "variance", `${emit.vec3}(4.3278e+09, 9.3046e+09, 6.6121e+09)`),
    emit.constant(
      "float",
      "extra",
      "1.6440828550896444e-8 * cos(phase * 2.2399e+06 + shift.x) * exp(phase2 * -4.5282e+09)",
    ),
    emit.constant(
      "vec3",
      "gauss",
      "amplitude * sqrt(variance * 6.283185307179586) * cos(pos * phase + shift) * exp(-phase2 * variance)",
    ),
    emit.constant("vec3", "xyz", `${emit.vec3}(gauss.x + extra, gauss.y, gauss.z) / 1.0685e-7`),
    `  return ${emit.mat3}(3.2404542, -0.9692660, 0.0556434, -1.5371385, 1.8760108, -0.2040259, -0.4985314, 0.0415560, 1.0572252) * xyz;`,
  ],
});

const filmFresnelFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "filmFresnel",
  returns: "vec3",
  params: [
    ["eta2", "float"],
    ["cosTheta", "float"],
    ["thickness", "float"],
    ["baseF0", "vec3"],
  ],
  body: [
    emit.constant("float", "filmIor", "mix(1.0, eta2, smoothstep(0.0, 0.03, thickness))"),
    emit.constant("float", "cos2Sq", "1.0 - (1.0 - cosTheta * cosTheta) / (filmIor * filmIor)"),
    `  if (cos2Sq < 0.0) { return ${emit.vec3}(1.0); }`,
    emit.constant("float", "cosTheta2", "sqrt(cos2Sq)"),
    emit.constant("float", "r0Root", "(filmIor - 1.0) / (filmIor + 1.0)"),
    emit.constant("float", "r12", `fSchlick(${emit.vec3}(r0Root * r0Root), 1.0, cosTheta).x`),
    emit.constant("float", "t121", "1.0 - r12"),
    emit.constant("float", "phi21", emit.select("filmIor < 1.0", "0.0", "PI_VAL")),
    emit.constant("vec3", "root", `sqrt(clamp(baseF0, ${emit.vec3}(0.0), ${emit.vec3}(0.9999)))`),
    emit.constant("vec3", "baseIor", `(${emit.vec3}(1.0) + root) / (${emit.vec3}(1.0) - root)`),
    emit.constant(
      "vec3",
      "r1Root",
      `(baseIor - ${emit.vec3}(filmIor)) / (baseIor + ${emit.vec3}(filmIor))`,
    ),
    emit.constant("vec3", "r23", "fSchlick(r1Root * r1Root, 1.0, cosTheta2)"),
    emit.constant(
      "vec3",
      "phi",
      `${emit.vec3}(phi21) + ${emit.vec3}(${emit.select("baseIor.x < filmIor", "PI_VAL", "0.0")}, ${emit.select("baseIor.y < filmIor", "PI_VAL", "0.0")}, ${emit.select("baseIor.z < filmIor", "PI_VAL", "0.0")})`,
    ),
    emit.constant("float", "opd", "2.0 * filmIor * thickness * cosTheta2"),
    emit.constant("vec3", "r123", `clamp(r12 * r23, ${emit.vec3}(1e-5), ${emit.vec3}(0.9999))`),
    emit.constant("vec3", "rs", `t121 * t121 * r23 / (${emit.vec3}(1.0) - r123)`),
    emit.constant("vec3", "cm1", `(rs - ${emit.vec3}(t121)) * sqrt(r123)`),
    emit.constant("vec3", "cm2", "cm1 * sqrt(r123)"),
    `  return max(${emit.vec3}(r12) + rs + cm1 * filmSensitivity(opd, phi) * 2.0 + cm2 * filmSensitivity(2.0 * opd, 2.0 * phi) * 2.0, ${emit.vec3}(0.0));`,
  ],
});

const schlickToF0Function = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "schlickToF0",
  returns: "vec3",
  params: [
    ["fresnel", "vec3"],
    ["dotVh", "float"],
  ],
  body: [
    emit.constant("float", "xx", "clamp(1.0 - dotVh, 0.0, 1.0)"),
    emit.constant("float", "x5", "clamp(xx * xx * xx * xx * xx, 0.0, 0.9999)"),
    `  return (fresnel - ${emit.vec3}(x5)) / (1.0 - x5);`,
  ],
});

const filmFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  filmSensitivityFunction(emit),
  filmFresnelFunction(emit),
  schlickToF0Function(emit),
];

export const layerFunctions = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
): readonly ShadingFunctionSpec[] => {
  const groups: readonly (readonly [boolean, readonly ShadingFunctionSpec[]])[] = [
    [features.sheen, sheenFunctions(emit)],
    [features.anisotropy, anisotropyFunctions(emit)],
    [features.diffuseRoughness, eonFunctions(emit)],
    [features.iridescence, filmFunctions(emit)],
  ];
  const out: ShadingFunctionSpec[] = [];
  for (const [enabled, specs] of groups) {
    if (enabled) {
      out.push(...specs);
    }
  }
  return out;
};
