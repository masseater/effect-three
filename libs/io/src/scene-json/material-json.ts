import {
  basicMaterial,
  depthMaterial,
  lambertMaterial,
  lineBasicMaterial,
  lineDashedMaterial,
  matcapMaterial,
  nodeMaterial,
  normalMaterial,
  phongMaterial,
  physicalMaterial,
  pointsMaterial,
  rawShaderMaterial,
  shaderMaterial,
  shadowMaterial,
  spriteMaterial,
  standardMaterial,
  toonMaterial,
} from "@effect-three/shading/materials";
import {
  Array as EffArray,
  Effect,
  Option,
  Predicate,
  Record as EffRecord,
  Schema,
  pipe,
} from "effect";

import { IoFormatError } from "#/types.ts";

import { MAP_FIELDS, MARK_FIELDS, STATE_FIELDS, SURFACE_FIELDS } from "./material-fields.ts";
import { isWrittenKey } from "./material-keys.ts";
import { iorOfReflectivity, reflectivityOfIor } from "./reflectivity.ts";

type Material = ReturnType<typeof standardMaterial>;

/** @hime5 effect-three.io.scene-json.material.known-type */
interface KnownType {
  readonly type: string;
  readonly make: (options: Partial<Material>) => Material;
}

/** @hime5 effect-three.io.scene-json.material.known-types */
const KNOWN_TYPES: Readonly<Record<Material["kind"], KnownType>> = {
  basic: { type: "MeshBasicMaterial", make: basicMaterial },
  lambert: { type: "MeshLambertMaterial", make: lambertMaterial },
  phong: { type: "MeshPhongMaterial", make: phongMaterial },
  toon: { type: "MeshToonMaterial", make: toonMaterial },
  normal: { type: "MeshNormalMaterial", make: normalMaterial },
  depth: { type: "MeshDepthMaterial", make: depthMaterial },
  matcap: { type: "MeshMatcapMaterial", make: matcapMaterial },
  shadow: { type: "ShadowMaterial", make: shadowMaterial },
  sprite: { type: "SpriteMaterial", make: spriteMaterial },
  points: { type: "PointsMaterial", make: pointsMaterial },
  "line-basic": { type: "LineBasicMaterial", make: lineBasicMaterial },
  "line-dashed": { type: "LineDashedMaterial", make: lineDashedMaterial },
  standard: { type: "MeshStandardMaterial", make: standardMaterial },
  physical: { type: "MeshPhysicalMaterial", make: physicalMaterial },
  shader: { type: "ShaderMaterial", make: shaderMaterial },
  "raw-shader": { type: "RawShaderMaterial", make: rawShaderMaterial },
  node: { type: "NodeMaterial", make: nodeMaterial },
};

/** @hime5 effect-three.io.scene-json.material.renamed */
const RENAMED_KEYS = {
  iridescenceIor: "iridescenceIOR",
  iridescenceThickness: "iridescenceThicknessMaximum",
} as const;

/** @hime5 effect-three.io.scene-json.material.look */
const MaterialLookSchema = Schema.Struct({
  ...STATE_FIELDS,
  ...SURFACE_FIELDS,
  ...MARK_FIELDS,
  userData: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optionalKey),
}).pipe(Schema.encodeKeys(RENAMED_KEYS));

/** @hime5 effect-three.io.scene-json.material.heading */
const MaterialHeadingSchema = Schema.Struct({
  uuid: Schema.optionalKey(Schema.String),
  type: Schema.String,
  iridescenceThicknessRange: Schema.Tuple([Schema.Finite, Schema.Finite]).pipe(Schema.optionalKey),
});

/** @hime5 effect-three.io.scene-json.material.maps */
const MaterialMapsSchema = Schema.Struct(MAP_FIELDS);

type MaterialLook = typeof MaterialLookSchema.Type;

/** @hime5 effect-three.io.scene-json.material.json */
type MaterialJson = Readonly<Record<string, unknown>>;

type NamedTexture = Extract<NonNullable<Material["envMap"]>, { readonly id: string }>;

/** @hime5 effect-three.io.scene-json.material.named-textures */
export type NamedTextures = Readonly<Record<string, NamedTexture>>;

const decodeHeading = Schema.decodeUnknownEffect(MaterialHeadingSchema);

const decodeLook = Schema.decodeUnknownEffect(MaterialLookSchema);

const decodeMaps = Schema.decodeUnknownEffect(MaterialMapsSchema);

const encodeLook = Schema.encodeEffect(MaterialLookSchema);

const unreadable = (issue: Error): IoFormatError =>
  IoFormatError.make({ format: "material json", reason: issue.message });

const textureId = (source: Material["envMap"] | Material["map"]): Option.Option<string> =>
  Option.fromUndefinedOr(source).pipe(
    Option.map((found) => {
      if ("texture" in found) {
        return found.texture.id;
      }
      return found.id;
    }),
  );

const usedMapIds = (material: Material): MaterialJson =>
  pipe(
    MAP_FIELDS,
    EffRecord.map((_slot, key) => textureId(material[key])),
    EffRecord.getSomes,
  );

export const materialTextures = (
  material: Material,
): readonly (NamedTexture | NonNullable<Material["map"]>)[] =>
  pipe(
    EffRecord.keys(MAP_FIELDS),
    EffArray.flatMap((key) => Option.toArray(Option.fromUndefinedOr(material[key]))),
    EffArray.map((source) => {
      if ("texture" in source) {
        return source.texture;
      }
      return source;
    }),
  );

const extrasOf = ({ userData }: Material): MaterialJson =>
  pipe(
    { userData },
    EffRecord.filter((values) => !EffRecord.isEmptyReadonlyRecord(values)),
  );

const finiteReach = (reach: number): Option.Option<number> =>
  Option.liftPredicate(reach, (value) => value < Number.POSITIVE_INFINITY);

const writtenTraits = (material: Material): Partial<Material> => {
  if (material.kind === "physical") {
    return { reflectivity: reflectivityOfIor(material.ior) };
  }
  return {};
};

const readTraits = (type: string, { reflectivity }: MaterialLook): Partial<Material> => {
  if (type === KNOWN_TYPES.physical.type && Predicate.isNotUndefined(reflectivity)) {
    return { ior: iorOfReflectivity(reflectivity) };
  }
  return {};
};

const unlessSame = <TMode extends string>(mode: TMode, shared: TMode): Option.Option<TMode> =>
  Option.liftPredicate(mode, (own) => own !== shared);

const ownAlphaBlend = (
  material: Material,
): Pick<MaterialLook, "blendDstAlpha" | "blendEquationAlpha" | "blendSrcAlpha"> => ({
  blendSrcAlpha: Option.getOrNull(unlessSame(material.blendSrcAlpha, material.blendSrc)),
  blendDstAlpha: Option.getOrNull(unlessSame(material.blendDstAlpha, material.blendDst)),
  blendEquationAlpha: Option.getOrNull(
    unlessSame(material.blendEquationAlpha, material.blendEquation),
  ),
});

export const materialToJson: (material: Material) => Effect.Effect<MaterialJson, IoFormatError> =
  Effect.fn(function* materialToJson(material: Material) {
    const maps = usedMapIds(material);
    const written = yield* encodeLook({
      ...material,
      ...writtenTraits(material),
      ...ownAlphaBlend(material),
      attenuationDistance: Option.getOrNull(finiteReach(material.attenuationDistance)),
      shadowSide: material.shadowSide ?? Option.getOrNull(Option.none()),
      specular: material.specularColor,
    }).pipe(Effect.mapError(unreadable));
    const look: MaterialJson = { ...written, ...maps };
    const isWritten = isWrittenKey(material.kind, EffRecord.keys(maps));
    return {
      metadata: { version: 4.7, type: "Material", generator: "Material.toJSON" },
      uuid: material.id,
      type: KNOWN_TYPES[material.kind].type,
      ...pipe(
        look,
        EffRecord.filter((_value, key) => isWritten(key)),
      ),
      ...extrasOf(material),
    };
  });

const findTextures = (
  maps: typeof MaterialMapsSchema.Type,
  textures: NamedTextures,
): Partial<Material> =>
  pipe(
    MAP_FIELDS,
    EffRecord.map((_slot, key) =>
      pipe(
        Option.fromNullishOr(maps[key]),
        Option.flatMap((uuid) => EffRecord.get(textures, uuid)),
        Option.getOrUndefined,
      ),
    ),
  );

const reachOf = (reach: number | null | undefined): Partial<Material> => {
  if (Predicate.isUndefined(reach)) {
    return {};
  }
  return { attenuationDistance: reach ?? Number.POSITIVE_INFINITY };
};

const alphaBlend = ({
  blendSrcAlpha,
  blendDstAlpha,
  blendEquationAlpha,
}: MaterialLook): Partial<Material> =>
  pipe(
    { blendSrcAlpha, blendDstAlpha, blendEquationAlpha },
    EffRecord.filter(Predicate.isNotNullish),
  );

const sharedLook = ({
  blendSrcAlpha: _blendSrcAlpha,
  blendDstAlpha: _blendDstAlpha,
  blendEquationAlpha: _blendEquationAlpha,
  specular,
  shadowSide,
  attenuationDistance,
  ...look
}: MaterialLook): Partial<Material> => ({
  ...look,
  ...reachOf(attenuationDistance),
  ...Option.match(Option.fromUndefinedOr(specular), {
    onNone: () => ({}),
    onSome: (specularColor) => ({ specularColor }),
  }),
  shadowSide: Option.getOrUndefined(Option.fromNullishOr(shadowSide)),
});

const namedBy = (id: string | undefined): Partial<Material> => {
  if (Predicate.isUndefined(id)) {
    return {};
  }
  return { id };
};

const filmRange = (range: readonly [number, number] | undefined): Partial<Material> => {
  if (Predicate.isUndefined(range)) {
    return {};
  }
  const [iridescenceThicknessMinimum, iridescenceThickness] = range;
  return { iridescenceThicknessMinimum, iridescenceThickness };
};

const knownType = (type: string): Effect.Effect<KnownType, IoFormatError> =>
  EffRecord.findFirst(KNOWN_TYPES, (known) => known.type === type).pipe(
    Option.map(([, known]) => known),
    Effect.fromOption,
    Effect.mapError(() =>
      IoFormatError.make({ format: "material json", reason: `${type} is not a known material` }),
    ),
  );

export const materialFromJson: (
  source: unknown,
  textures?: NamedTextures,
) => Effect.Effect<Material, IoFormatError> = Effect.fn(function* materialFromJson(
  source: unknown,
  textures: NamedTextures = {},
) {
  const heading = yield* decodeHeading(source).pipe(Effect.mapError(unreadable));
  const look = yield* decodeLook(source).pipe(Effect.mapError(unreadable));
  const maps = yield* decodeMaps(source).pipe(Effect.mapError(unreadable));
  const { make } = yield* knownType(heading.type);
  return make({
    ...sharedLook(look),
    ...alphaBlend(look),
    ...findTextures(maps, textures),
    ...readTraits(heading.type, look),
    ...filmRange(heading.iridescenceThicknessRange),
    ...namedBy(heading.uuid),
  });
});
