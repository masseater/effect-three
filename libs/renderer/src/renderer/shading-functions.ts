import { Array as EffArray } from "effect";

import type { ShadingEmitter, ShadingFunctionSpec } from "./shading-dialect.ts";
import type { ShadingFeatures } from "./shading-features.ts";
import { layerFunctions } from "./shading-layer-functions.ts";

const evalLightDirFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "evalLightDir",
  returns: "vec4",
  params: [
    ["posType", "vec4"],
    ["worldPos", "vec3"],
  ],
  body: [
    `  if (posType.w < 1.5) { return ${emit.vec4}(normalize(posType.xyz), 0.0); }`,
    emit.constant("vec3", "delta", "posType.xyz - worldPos"),
    emit.constant("float", "dist", "max(length(delta), 1e-4)"),
    `  return ${emit.vec4}(delta / dist, dist);`,
  ],
});

const evalLightAttenFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "evalLightAtten",
  returns: "float",
  params: [
    ["posType", "vec4"],
    ["colorInt", "vec4"],
    ["dirDecay", "vec4"],
    ["spotParams", "vec4"],
    ["lightDir", "vec3"],
    ["dist", "float"],
  ],
  body: [
    "  if (posType.w < 1.5) { return 1.0; }",
    emit.mutable("float", "atten", "1.0 / max(pow(dist, dirDecay.w), 0.01)"),
    "  if (colorInt.w > 0.0) {",
    emit.constant("float", "ratio", "dist / colorInt.w"),
    emit.constant("float", "win", "clamp(1.0 - ratio * ratio * ratio * ratio, 0.0, 1.0)"),
    "    atten = atten * win * win;",
    "  }",
    "  if (posType.w > 2.5) {",
    emit.constant("float", "cosAng", "dot(lightDir, normalize(dirDecay.xyz))"),
    emit.constant("float", "span", "max(1e-6, spotParams.y - spotParams.x)"),
    emit.constant("float", "lin", "clamp((cosAng - spotParams.x) / span, 0.0, 1.0)"),
    "    atten = atten * lin * lin * (3.0 - 2.0 * lin);",
    "  }",
    "  return atten;",
  ],
});

const lightFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  evalLightDirFunction(emit),
  evalLightAttenFunction(emit),
];

const fresnelFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "fSchlick",
  returns: "vec3",
  params: [
    ["f0", "vec3"],
    ["f90", "float"],
    ["dotVh", "float"],
  ],
  body: [
    emit.constant("float", "fresnel", "exp2((dotVh * -5.55473 - 6.98316) * dotVh)"),
    `  return f0 * (1.0 - fresnel) + ${emit.vec3}(f90 * fresnel);`,
  ],
});

const phongFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  {
    name: "brdfBlinnPhong",
    returns: "vec3",
    params: [
      ["lightDir", "vec3"],
      ["viewDir", "vec3"],
      ["normal", "vec3"],
      ["specular", "vec3"],
      ["shininess", "float"],
    ],
    body: [
      emit.constant("vec3", "halfDir", "normalize(lightDir + viewDir)"),
      emit.constant("float", "dotNh", "clamp(dot(normal, halfDir), 0.0, 1.0)"),
      emit.constant("float", "dotVh", "clamp(dot(viewDir, halfDir), 0.0, 1.0)"),
      emit.constant(
        "float",
        "dist",
        "(shininess * 0.5 + 1.0) * INV_PI * pow(max(dotNh, 1e-8), shininess)",
      ),
      "  return fSchlick(specular, 1.0, dotVh) * (0.25 * dist);",
    ],
  },
];

const ggxLobeFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "ggxLobe",
  returns: "float",
  params: [
    ["rough", "float"],
    ["dotNl", "float"],
    ["dotNv", "float"],
    ["dotNh", "float"],
  ],
  body: [
    emit.constant("float", "alpha", "max(rough, 0.045) * max(rough, 0.045)"),
    emit.constant("float", "a2", "alpha * alpha"),
    emit.constant("float", "gv", "dotNl * sqrt(a2 + (1.0 - a2) * dotNv * dotNv)"),
    emit.constant("float", "gl", "dotNv * sqrt(a2 + (1.0 - a2) * dotNl * dotNl)"),
    emit.constant("float", "denom", "1.0 - dotNh * dotNh * (1.0 - a2)"),
    "  return (0.5 / max(gv + gl, 1e-6)) * (a2 / (denom * denom)) * INV_PI;",
  ],
});

const envMultiScatterFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "envMultiScatter",
  returns: "vec3",
  params: [
    ["specular", "vec3"],
    ["f90", "float"],
    ["dfg", "vec2"],
  ],
  body: [
    emit.constant("vec3", "fssEss", `specular * dfg.x + ${emit.vec3}(f90 * dfg.y)`),
    emit.constant("float", "ems", "1.0 - (dfg.x + dfg.y)"),
    emit.constant("vec3", "favg", `specular + (${emit.vec3}(1.0) - specular) * 0.047619`),
    emit.constant("vec3", "fms", `fssEss * favg / (${emit.vec3}(1.0) - ems * favg)`),
    "  return fssEss + fms * ems;",
  ],
});

const multiBounceOcclusionFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "multiBounceOcclusion",
  returns: "vec3",
  params: [
    ["visibility", "float"],
    ["albedo", "vec3"],
  ],
  body: [
    emit.constant("vec3", "ca", `albedo * 2.0404 - ${emit.vec3}(0.3324)`),
    emit.constant("vec3", "cb", `albedo * -4.7951 + ${emit.vec3}(0.6417)`),
    emit.constant("vec3", "cc", `albedo * 2.7552 + ${emit.vec3}(0.6903)`),
    `  return max(((visibility * ca + cb) * visibility + cc) * visibility, ${emit.vec3}(visibility));`,
  ],
});

const specularOcclusionFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "specularOcclusion",
  returns: "float",
  params: [
    ["dotNv", "float"],
    ["ao", "float"],
    ["rough", "float"],
  ],
  body: [
    emit.constant("float", "aoExp", "exp2(-(1.0 - rough * -16.0))"),
    "  return clamp(ao - (1.0 - pow(max(dotNv + ao, 1e-8), aoExp)), 0.0, 1.0);",
  ],
});

const ggxFunctions = (emit: ShadingEmitter): readonly ShadingFunctionSpec[] => [
  ggxLobeFunction(emit),
  envMultiScatterFunction(emit),
  multiBounceOcclusionFunction(emit),
  specularOcclusionFunction(emit),
];

const hemiRadianceFunction = (emit: ShadingEmitter): ShadingFunctionSpec => ({
  name: "hemiRadiance",
  returns: "vec3",
  params: [
    ["lookup", "vec3"],
    ["lookupNormal", "vec3"],
    ["rough", "float"],
    ["sky", "vec3"],
    ["ground", "vec3"],
    ["up", "vec3"],
  ],
  body: [
    emit.constant("float", "alpha", "rough * rough"),
    emit.constant("vec3", "dir", "normalize(mix(lookup, lookupNormal, alpha * alpha))"),
    emit.constant("float", "lobe", "alpha * 2.0 / (alpha + 1.0)"),
    emit.constant("float", "dotRl", "dot(dir, up)"),
    emit.constant(
      "float",
      "halfWidth",
      `length(${emit.vec2}(${emit.dx("dotRl")}, ${emit.dy("dotRl")})) * 0.5`,
    ),
    emit.constant("float", "width2", "lobe * lobe * (1.0 - dotRl * dotRl)"),
    emit.constant("float", "upper", "sqrt((dotRl + halfWidth) * (dotRl + halfWidth) + width2)"),
    emit.constant("float", "lower", "sqrt((dotRl - halfWidth) * (dotRl - halfWidth) + width2)"),
    emit.constant("float", "weight", "clamp(dotRl / max(upper + lower, 2e-4) + 0.5, 0.0, 1.0)"),
    "  return mix(ground, sky, weight) * INV_PI;",
  ],
});

const environmentFunctions = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
): readonly ShadingFunctionSpec[] => {
  if (!features.environment) {
    return [];
  }
  const { environment, envRotation } = emit.inputs;
  return [
    {
      name: "envRadiance",
      returns: "vec3",
      params: [
        ["lookup", "vec3"],
        ["lookupNormal", "vec3"],
        ["rough", "float"],
      ],
      body: [
        emit.constant("float", "alpha", "rough * rough"),
        emit.constant("vec3", "dir", "normalize(mix(lookup, lookupNormal, alpha * alpha))"),
        emit.constant("vec3", "turned", `(${envRotation} * ${emit.vec4}(dir, 0.0)).xyz`),
        emit.constant("float", "lod", `${environment}.y * rough * (2.0 - rough)`),
        `  return ${emit.envSample("turned", "lod")} * ${environment}.x;`,
      ],
    },
  ];
};

const shadingConstants = (emit: ShadingEmitter): readonly string[] => {
  const entries = [
    ["PI_VAL", "3.141592653589793"],
    ["INV_PI", "0.3183098861837907"],
    ["FON_A", "0.2877934092"],
    ["FON_AVERAGE", "0.0724882125"],
  ] as const;
  if (emit.dialect === "wgsl") {
    return EffArray.map(
      ([name, value]: readonly [string, string]) => `const ${name}: f32 = ${value};`,
    )(entries);
  }
  return EffArray.map(
    ([name, value]: readonly [string, string]) => `const float ${name} = ${value};`,
  )(entries);
};

const modelFunctions = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
): readonly ShadingFunctionSpec[] => {
  if (features.model === "unlit" || features.model === "matcap") {
    return [];
  }
  if (features.model === "phong") {
    return [...lightFunctions(emit), fresnelFunction(emit), ...phongFunctions(emit)];
  }
  if (features.model !== "physical") {
    return lightFunctions(emit);
  }
  return [
    ...lightFunctions(emit),
    fresnelFunction(emit),
    ...ggxFunctions(emit),
    hemiRadianceFunction(emit),
    ...layerFunctions(emit, features),
  ];
};

export const emitShadingFunctions = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
): readonly string[] => [
  ...shadingConstants(emit),
  ...EffArray.flatMap(
    [...modelFunctions(emit, features), ...environmentFunctions(emit, features)],
    (spec) => emit.define(spec),
  ),
];
