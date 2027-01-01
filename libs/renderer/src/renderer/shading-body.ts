import type { CustomLightingLines } from "./custom-lighting.ts";
import type { ShadingEmitter } from "./shading-dialect.ts";
import type { ShadingFeatures, ShadingModel } from "./shading-features.ts";

/** @hime5 effect-three.renderer.shading-body.spec */
export interface ShadingBodySpec {
  readonly features: ShadingFeatures;
  readonly maxLights: number;
  readonly custom: CustomLightingLines;
  readonly overrides: readonly string[];
  readonly customLights: readonly string[];
  readonly lightShadows: readonly string[];
}

const rotateToView = (emit: ShadingEmitter, vec: string): string =>
  `(${emit.inputs.viewMatrix} * ${emit.vec4}(${vec}, 0.0)).xyz`;

const saturate = (expr: string): string => `clamp(${expr}, 0.0, 1.0)`;

const viewDirLine = (emit: ShadingEmitter): string =>
  emit.constant(
    "vec3",
    "viewDir",
    emit.select(
      `${emit.inputs.projMatrix}[3][3] == 1.0`,
      `normalize(${emit.inputs.cameraWorldMatrix}[2].xyz)`,
      `normalize(${emit.inputs.cameraPos} - vWorldPos)`,
    ),
  );

const when = (enabled: boolean, lines: readonly string[]): readonly string[] => {
  if (enabled) {
    return lines;
  }
  return [];
};

const surfaceStateLines = (emit: ShadingEmitter, spec: ShadingBodySpec): readonly string[] => [
  viewDirLine(emit),
  emit.mutable("float", "rough", emit.inputs.roughness),
  emit.mutable("float", "metal", emit.inputs.metalness),
  emit.mutable("float", "coatVal", emit.inputs.clearcoat),
  emit.mutable("float", "coatRough", emit.inputs.clearcoatRoughness),
  emit.mutable("float", "aoFactor", "1.0"),
  emit.mutable("vec3", "emissiveCol", emit.inputs.emissive),
  ...spec.overrides,
  emit.mutable("vec3", "directDiffuse", `${emit.vec3}(0.0)`),
  emit.mutable("vec3", "directSpecular", `${emit.vec3}(0.0)`),
  emit.mutable("vec3", "irradiance", emit.inputs.ambient),
  `  if (${emit.inputs.hasHemi} > 0.5) {`,
  `    irradiance = irradiance + mix(${emit.inputs.hemiGround}, ${emit.inputs.hemiSky}, dot(norm, ${emit.inputs.hemiDir}) * 0.5 + 0.5);`,
  "  }",
  ...when(spec.features.environment, [
    `  if (${emit.inputs.environment}.x > 0.0) {`,
    "    irradiance = irradiance + envRadiance(norm, norm, 1.0) * PI_VAL;",
    "  }",
  ]),
];

const lightLoopLines = (
  emit: ShadingEmitter,
  spec: ShadingBodySpec,
  contribution: readonly string[],
): readonly string[] =>
  emit.lightLoop(spec.maxLights, [
    emit.constant("vec4", "dirDist", "evalLightDir(posType, vWorldPos)"),
    emit.constant("vec3", "lightDir", "dirDist.xyz"),
    emit.constant("float", "nDotL", saturate("dot(norm, lightDir)")),
    emit.mutable(
      "float",
      "atten",
      "evalLightAtten(posType, colorInt, dirDecay, spotParams, lightDir, dirDist.w)",
    ),
    ...spec.customLights,
    emit.mutable("float", "lightShadow", "1.0"),
    ...spec.lightShadows,
    emit.constant("vec3", "lightColor", "colorInt.xyz * (atten * lightShadow)"),
    ...contribution,
  ]);

const whenLit = (emit: ShadingEmitter, lines: readonly string[]): readonly string[] => [
  `    if (dot(abs(lightColor), ${emit.vec3}(1.0)) > 0.0) {`,
  ...lines,
  "    }",
];

const toonSetupLines = (emit: ShadingEmitter): readonly string[] => [
  emit.constant("float", "toonCoord", "dot(norm, lightDir) * 0.5 + 0.5"),
  emit.constant("float", "toonWidth", "fwidth(toonCoord) * 0.5"),
  emit.constant(
    "float",
    "toonBand",
    "mix(0.7, 1.0, smoothstep(0.7 - toonWidth, 0.7 + toonWidth, toonCoord))",
  ),
  "    directDiffuse = directDiffuse + lightColor * baseColor * (toonBand * INV_PI);",
];

const simpleContribution = (emit: ShadingEmitter, features: ShadingFeatures): readonly string[] => {
  if (features.model === "toon") {
    return toonSetupLines(emit);
  }
  const diffuse = "    directDiffuse = directDiffuse + lightColor * baseColor * (nDotL * INV_PI);";
  if (features.model === "phong") {
    return whenLit(emit, [
      diffuse,
      `    directSpecular = directSpecular + lightColor * nDotL * brdfBlinnPhong(lightDir, viewDir, norm, ${emit.inputs.specular}.xyz, max(${emit.inputs.specular}.w, 1e-4));`,
    ]);
  }
  return [diffuse];
};

const simpleLitLines = (emit: ShadingEmitter, spec: ShadingBodySpec): readonly string[] => [
  ...surfaceStateLines(emit, spec),
  ...lightLoopLines(emit, spec, simpleContribution(emit, spec.features)),
  emit.mutable(
    "vec3",
    "litColor",
    "emissiveCol + directDiffuse + directSpecular + irradiance * baseColor * (aoFactor * INV_PI)",
  ),
];

const customLitLines = (emit: ShadingEmitter, spec: ShadingBodySpec): readonly string[] => [
  ...surfaceStateLines(emit, spec),
  ...lightLoopLines(emit, spec, spec.custom.direct),
  ...spec.custom.settle,
];

const shadowMaskLines = (emit: ShadingEmitter, spec: ShadingBodySpec): readonly string[] => [
  emit.mutable("float", "shadowMask", "1.0"),
  ...lightLoopLines(emit, spec, ["    shadowMask = shadowMask * lightShadow;"]),
  "  outAlpha = outAlpha * (1.0 - shadowMask);",
  emit.mutable("vec3", "litColor", "baseColor"),
];

const roughnessLines = (emit: ShadingEmitter, features: ShadingFeatures): readonly string[] => [
  emit.constant("vec3", "viewGeomNormal", rotateToView(emit, "geomNormal")),
  emit.constant(
    "vec3",
    "normalDelta",
    `max(abs(${emit.dx("viewGeomNormal")}), abs(${emit.dy("viewGeomNormal")}))`,
  ),
  emit.constant("float", "geomRough", "max(max(normalDelta.x, normalDelta.y), normalDelta.z)"),
  "  rough = min(max(rough, 0.045) + geomRough, 1.0);",
  ...when(features.clearcoat, ["  coatRough = min(max(coatRough, 0.045) + geomRough, 1.0);"]),
];

const specularSetupLines = (emit: ShadingEmitter, features: ShadingFeatures): readonly string[] => {
  const blended = [
    emit.constant("vec3", "specBlend", "mix(specBase, baseColor, metal)"),
    emit.constant("vec3", "diffuseColor", "baseColor * (1.0 - metal)"),
    emit.constant("float", "dotNv", saturate("dot(norm, viewDir)")),
    emit.constant("vec2", "dfg", emit.dfg("rough", "dotNv")),
    emit.constant(
      "vec3",
      "scatterBoost",
      `specBlend * (1.0 / (dfg.x + dfg.y) - 1.0) + ${emit.vec3}(1.0)`,
    ),
  ];
  if (!features.layered) {
    return [
      emit.constant("vec3", "specBase", `${emit.vec3}(0.04)`),
      emit.constant("float", "specF90", "1.0"),
      ...blended,
    ];
  }
  return [
    emit.constant(
      "float",
      "iorRatio",
      `(${emit.inputs.film}.w - 1.0) / (${emit.inputs.film}.w + 1.0)`,
    ),
    emit.constant(
      "vec3",
      "specBase",
      `min(${emit.inputs.specular}.xyz * (iorRatio * iorRatio), ${emit.vec3}(1.0)) * ${emit.inputs.specular}.w`,
    ),
    emit.constant("float", "specF90", `mix(${emit.inputs.specular}.w, 1.0, metal)`),
    ...blended,
  ];
};

const filmSetupLines = (emit: ShadingEmitter, features: ShadingFeatures): readonly string[] => {
  const { film } = emit.inputs;
  if (!features.iridescence) {
    return [
      emit.constant("vec3", "scatterDielectric", "envMultiScatter(specBase, specF90, dfg)"),
      emit.constant("vec3", "scatterMetal", "envMultiScatter(baseColor, specF90, dfg)"),
    ];
  }
  return [
    emit.constant("vec3", "filmDielectric", `filmFresnel(${film}.y, dotNv, ${film}.z, specBase)`),
    emit.constant("vec3", "filmMetal", `filmFresnel(${film}.y, dotNv, ${film}.z, baseColor)`),
    emit.constant("vec3", "filmBlend", "mix(filmDielectric, filmMetal, metal)"),
    emit.constant(
      "vec3",
      "scatterDielectric",
      `envMultiScatter(mix(specBase, schlickToF0(filmDielectric, dotNv), ${film}.x), specF90, dfg)`,
    ),
    emit.constant(
      "vec3",
      "scatterMetal",
      `envMultiScatter(mix(baseColor, schlickToF0(filmMetal, dotNv), ${film}.x), specF90, dfg)`,
    ),
  ];
};

const anisotropySetupLines = (emit: ShadingEmitter): readonly string[] => [
  emit.constant("vec3", "posDx", emit.dx("vWorldPos")),
  emit.constant("vec3", "posDy", emit.dy("vWorldPos")),
  emit.constant("vec2", "uvDx", emit.dx("vUv")),
  emit.constant("vec2", "uvDy", emit.dy("vUv")),
  emit.constant("vec3", "perpDy", "cross(posDy, norm)"),
  emit.constant("vec3", "perpDx", "cross(norm, posDx)"),
  emit.constant("vec3", "rawTangent", "perpDy * uvDx.x + perpDx * uvDy.x"),
  emit.constant("vec3", "rawBitangent", "perpDy * uvDx.y + perpDx * uvDy.y"),
  emit.constant(
    "float",
    "tangentDet",
    "max(dot(rawTangent, rawTangent), dot(rawBitangent, rawBitangent))",
  ),
  emit.constant(
    "float",
    "tangentScale",
    emit.select(
      "tangentDet == 0.0",
      "0.0",
      `faceSign * ${emit.inverseSqrt}(max(tangentDet, 1e-30))`,
    ),
  ),
  emit.constant("float", "anisoLength", `length(${emit.inputs.lobes}.zw)`),
  emit.constant("vec2", "anisoDir", `${emit.inputs.lobes}.zw / anisoLength`),
  emit.constant("float", "anisoAmount", saturate("anisoLength")),
  emit.constant("float", "alphaTangent", "mix(rough * rough, 1.0, anisoAmount * anisoAmount)"),
  emit.constant(
    "vec3",
    "anisoT",
    "(rawTangent * anisoDir.x + rawBitangent * anisoDir.y) * tangentScale",
  ),
  emit.constant(
    "vec3",
    "anisoB",
    "(rawBitangent * anisoDir.x - rawTangent * anisoDir.y) * tangentScale",
  ),
  emit.constant("float", "bendKeep", "1.0 - anisoAmount * (1.0 - rough)"),
  emit.constant(
    "vec3",
    "radianceNormal",
    "normalize(mix(normalize(cross(cross(anisoB, viewDir), anisoB)), norm, bendKeep * bendKeep * bendKeep * bendKeep))",
  ),
];

const sheenSetupLines = (emit: ShadingEmitter): readonly string[] => [
  emit.constant("vec3", "sheenTint", `${emit.inputs.sheen}.xyz`),
  emit.constant("float", "sheenRough", `${emit.inputs.sheen}.w`),
  emit.constant("float", "sheenPeak", "max(max(sheenTint.x, sheenTint.y), sheenTint.z)"),
  emit.constant("float", "sheenAlbedoV", "sheenAlbedo(dotNv, sheenRough)"),
  emit.mutable("vec3", "sheenLight", `${emit.vec3}(0.0)`),
];

const specularLobeExpr = (features: ShadingFeatures, view: string): string => {
  if (features.anisotropy) {
    return `ggxAnisotropicLobe(rough, alphaTangent, ${view}LightTbn, ${view}Tbn, ${view}HalfTbn)`;
  }
  return `ggxLobe(rough, nDotL, ${saturate(`dot(norm, ${view})`)}, ${saturate(`dot(norm, ${view}Half)`)})`;
};

const specularLobeLines = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
  view: string,
): readonly string[] => {
  const project = (vec: string): string =>
    `${emit.vec3}(dot(anisoT, ${vec}), dot(anisoB, ${vec}), dot(norm, ${vec}))`;
  let fresnel = `fSchlick(specBlend, specF90, ${view}DotVh)`;
  if (features.iridescence) {
    fresnel = `mix(${fresnel}, filmBlend, ${emit.inputs.film}.x)`;
  }
  return [
    emit.constant("vec3", `${view}Half`, `normalize(lightDir + ${view})`),
    emit.constant("float", `${view}DotVh`, saturate(`dot(${view}, ${view}Half)`)),
    ...when(features.anisotropy, [
      emit.constant("vec3", `${view}LightTbn`, project("lightDir")),
      emit.constant("vec3", `${view}Tbn`, project(view)),
      emit.constant("vec3", `${view}HalfTbn`, project(`${view}Half`)),
    ]),
    emit.constant("vec3", `${view}Spec`, `${fresnel} * ${specularLobeExpr(features, view)}`),
    emit.constant("vec3", `${view}Fresnel`, `fSchlick(specBase, specF90, ${view}DotVh)`),
  ];
};

const layerContributionLines = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
): readonly string[] => [
  ...when(features.sheen, [
    `    sheenLight = sheenLight + lightIrradiance * sheenTint * sheenLobe(sheenRough, nDotL, dotNv, ${saturate("dot(norm, normalize(lightDir + viewDir))")});`,
    "    lightIrradiance = lightIrradiance * (1.0 - sheenPeak * max(sheenAlbedoV, sheenAlbedo(nDotL, sheenRough)));",
  ]),
  ...when(features.clearcoat, [
    emit.constant("vec3", "coatHalf", "normalize(lightDir + viewDir)"),
    emit.constant("float", "coatDotNl", saturate("dot(coatNormal, lightDir)")),
    `    coatLight = coatLight + lightColor * coatDotNl * fSchlick(${emit.vec3}(0.04), 1.0, ${saturate("dot(viewDir, coatHalf)")}) * ggxLobe(coatRough, coatDotNl, coatDotNv, ${saturate("dot(coatNormal, coatHalf)")});`,
  ]),
];

const diffuseBrdfExpr = (emit: ShadingEmitter, features: ShadingFeatures): string => {
  if (features.diffuseRoughness) {
    return `brdfEon(baseColor, ${saturate(`${emit.inputs.lobes}.x`)}, nDotL, dotNv, dot(lightDir, viewDir)) * (1.0 - metal)`;
  }
  return "diffuseColor * INV_PI";
};

const physicalContribution = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
): readonly string[] => {
  let fresnel = "viewDirFresnel";
  let specular = "viewDirSpec";
  const retro = saturate(`${emit.inputs.lobes}.y`);
  if (features.retroreflection) {
    fresnel = `mix(viewDirFresnel, retroDirFresnel, ${retro})`;
    specular = `mix(viewDirSpec, retroDirSpec, ${retro})`;
  }
  return whenLit(emit, [
    emit.mutable("vec3", "lightIrradiance", "lightColor * nDotL"),
    ...layerContributionLines(emit, features),
    ...specularLobeLines(emit, features, "viewDir"),
    ...when(features.retroreflection, [
      emit.constant("vec3", "retroDir", "reflect(-viewDir, norm)"),
      ...specularLobeLines(emit, features, "retroDir"),
    ]),
    `    directDiffuse = directDiffuse + lightIrradiance * (${diffuseBrdfExpr(emit, features)}) * (${emit.vec3}(1.0) - ${fresnel});`,
    `    directSpecular = directSpecular + lightIrradiance * ${specular} * scatterBoost;`,
  ]);
};

const hemiRadianceExpr = (emit: ShadingEmitter, lookup: string): string =>
  `hemiRadiance(${lookup}, ${emit.inputs.hemiSky}, ${emit.inputs.hemiGround}, ${emit.inputs.hemiDir})`;

const environmentRadianceLines = (
  emit: ShadingEmitter,
  features: ShadingFeatures,
  normal: string,
): readonly string[] => {
  const mirrored = `envRadiance(reflect(-viewDir, ${normal}), ${normal}, rough)`;
  let along = mirrored;
  if (features.retroreflection) {
    along = `mix(${mirrored}, envRadiance(viewDir, ${normal}, rough), ${saturate(`${emit.inputs.lobes}.y`)})`;
  }
  return [
    `  if (${emit.inputs.environment}.x > 0.0) {`,
    `    radiance = radiance + ${along};`,
    ...when(features.clearcoat, [
      "    coatRadiance = coatRadiance + envRadiance(reflect(-viewDir, coatNormal), coatNormal, coatRough);",
    ]),
    "  }",
  ];
};

const radianceLines = (emit: ShadingEmitter, features: ShadingFeatures): readonly string[] => {
  let normal = "norm";
  if (features.anisotropy) {
    normal = "radianceNormal";
  }
  const mirrored = hemiRadianceExpr(emit, `reflect(-viewDir, ${normal}), ${normal}, rough`);
  let along = mirrored;
  if (features.retroreflection) {
    along = `mix(${mirrored}, ${hemiRadianceExpr(emit, `viewDir, ${normal}, rough`)}, ${saturate(`${emit.inputs.lobes}.y`)})`;
  }
  return [
    emit.mutable("vec3", "radiance", `${emit.inputs.ambient} * INV_PI`),
    ...when(features.clearcoat, [
      emit.mutable("vec3", "coatRadiance", `${emit.inputs.ambient} * INV_PI`),
    ]),
    `  if (${emit.inputs.hasHemi} > 0.5) {`,
    `    radiance = radiance + ${along};`,
    ...when(features.clearcoat, [
      `    coatRadiance = coatRadiance + ${hemiRadianceExpr(emit, "reflect(-viewDir, coatNormal), coatNormal, coatRough")};`,
    ]),
    "  }",
    ...environmentRadianceLines(emit, features, normal),
  ];
};

const indirectDiffuseBrdf = (emit: ShadingEmitter, features: ShadingFeatures): string => {
  if (features.diffuseRoughness) {
    return `eonAlbedo(baseColor, ${saturate(`${emit.inputs.lobes}.x`)}, dotNv) * ((1.0 - metal) * INV_PI)`;
  }
  return "diffuseColor * INV_PI";
};

const indirectLines = (emit: ShadingEmitter, features: ShadingFeatures): readonly string[] => [
  ...radianceLines(emit, features),
  emit.mutable(
    "vec3",
    "indirectDiffuse",
    `irradiance * multiBounceOcclusion(aoFactor, diffuseColor) * (${indirectDiffuseBrdf(emit, features)}) * (${emit.vec3}(1.0) - scatterDielectric)`,
  ),
  emit.mutable(
    "vec3",
    "indirectSpecular",
    "radiance * mix(scatterDielectric, scatterMetal, metal)",
  ),
  ...when(features.sheen, [
    "  sheenLight = sheenLight + irradiance * aoFactor * sheenTint * (sheenAlbedoV * INV_PI);",
    "  indirectDiffuse = indirectDiffuse * (1.0 - sheenPeak * sheenAlbedoV);",
    "  indirectSpecular = indirectSpecular * (1.0 - sheenPeak * sheenAlbedoV);",
  ]),
  "  indirectSpecular = indirectSpecular * multiBounceOcclusion(specularOcclusion(dotNv, aoFactor, rough), specBlend);",
];

const clearcoatFinishLines = (emit: ShadingEmitter): readonly string[] => [
  emit.constant("vec2", "coatDfg", emit.dfg("coatRough", "coatDotNv")),
  "  coatLight = coatLight + coatRadiance * ((0.04 * coatDfg.x + coatDfg.y) * specularOcclusion(coatDotNv, aoFactor, coatRough));",
  `  litColor = litColor * (${emit.vec3}(1.0) - coatVal * fSchlick(${emit.vec3}(0.04), 1.0, coatDotNv)) + coatLight * coatVal;`,
];

const physicalLitLines = (emit: ShadingEmitter, spec: ShadingBodySpec): readonly string[] => {
  const { features } = spec;
  return [
    ...surfaceStateLines(emit, spec),
    ...roughnessLines(emit, features),
    ...specularSetupLines(emit, features),
    ...filmSetupLines(emit, features),
    ...when(features.anisotropy, anisotropySetupLines(emit)),
    ...when(features.sheen, sheenSetupLines(emit)),
    ...when(features.clearcoat, [
      emit.constant("vec3", "coatNormal", "norm"),
      emit.constant("float", "coatDotNv", saturate("dot(coatNormal, viewDir)")),
      emit.mutable("vec3", "coatLight", `${emit.vec3}(0.0)`),
    ]),
    ...lightLoopLines(emit, spec, physicalContribution(emit, features)),
    ...indirectLines(emit, features),
    emit.mutable(
      "vec3",
      "litColor",
      "directDiffuse + directSpecular + indirectDiffuse + indirectSpecular",
    ),
    ...when(features.clearcoat, clearcoatFinishLines(emit)),
    ...when(features.sheen, ["  litColor = litColor + sheenLight;"]),
    "  litColor = litColor + emissiveCol;",
  ];
};

const matcapLines = (emit: ShadingEmitter): readonly string[] => [
  viewDirLine(emit),
  emit.constant("vec3", "viewDirView", rotateToView(emit, "viewDir")),
  emit.constant("vec3", "matcapX", `normalize(${emit.vec3}(viewDirView.z, 0.0, -viewDirView.x))`),
  emit.constant(
    "float",
    "matcapV",
    `dot(cross(viewDirView, matcapX), ${rotateToView(emit, "norm")}) * 0.495 + 0.5`,
  ),
  emit.mutable("vec3", "litColor", "baseColor * mix(0.2, 0.8, matcapV)"),
];

const displayedColor = (emit: ShadingEmitter, color: string): readonly string[] => [
  emit.constant("vec3", "displayColor", color),
  emit.mutable(
    "vec3",
    "litColor",
    `mix(pow(displayColor * 0.9478672986 + ${emit.vec3}(0.0521327014), ${emit.vec3}(2.4)), displayColor * 0.0773993808, step(displayColor, ${emit.vec3}(0.04045)))`,
  ),
];

const depthLines = (emit: ShadingEmitter): readonly string[] => [
  emit.constant("float", "distCam", `length(${emit.inputs.cameraPos} - vWorldPos)`),
  emit.constant(
    "float",
    "span",
    `max(${emit.inputs.cameraFar} - ${emit.inputs.cameraNear}, 0.0001)`,
  ),
  emit.constant(
    "float",
    "depthNorm",
    `1.0 - clamp((distCam - ${emit.inputs.cameraNear}) / span, 0.0, 1.0)`,
  ),
  ...displayedColor(emit, `${emit.vec3}(depthNorm)`),
];

const normalLines = (emit: ShadingEmitter): readonly string[] =>
  displayedColor(emit, `${rotateToView(emit, "norm")} * 0.5 + ${emit.vec3}(0.5)`);

/** @hime5 effect-three.renderer.shading-body.lines-by-model */
const LINES_BY_MODEL: Readonly<
  Record<ShadingModel, (emit: ShadingEmitter, spec: ShadingBodySpec) => readonly string[]>
> = {
  unlit: (emit) => [emit.mutable("vec3", "litColor", "baseColor")],
  matcap: matcapLines,
  normal: normalLines,
  depth: depthLines,
  shadow: shadowMaskLines,
  physical: physicalLitLines,
  lambert: simpleLitLines,
  phong: simpleLitLines,
  toon: simpleLitLines,
  custom: customLitLines,
};

export const emitLitBody = (emit: ShadingEmitter, spec: ShadingBodySpec): readonly string[] =>
  LINES_BY_MODEL[spec.features.model](emit, spec);
