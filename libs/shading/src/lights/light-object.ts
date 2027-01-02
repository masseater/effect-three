import { createColor, createVec3, vec3 } from "@effect-three/math/math";
import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";
import { createObject3D, objectClass } from "@effect-three/spatial/scene";

import type { LightDescriptor, LightKind, ShadowConfig, Vec3 } from "#/types.ts";

import {
  ambientLight,
  directionalLight,
  hemisphereLight,
  iesSpotLight,
  lightProbe,
  pointLight,
  projectorLight,
  rectAreaLight,
  shadowConfig,
} from "./descriptors.ts";
import type {
  IesSpotLightOptions,
  ProjectorLightOptions,
  ShadowConfigOptions,
} from "./descriptors.ts";

type NodeOptions = NonNullable<Parameters<typeof createObject3D>[0]>;

type SceneNode = ReturnType<typeof createObject3D>;

type CopySource = Parameters<SceneNode["copy"]>[0];

type LightColor = ReturnType<typeof createColor>;

type LightColorInput = NonNullable<Parameters<typeof createColor>[0]>;

/** @hime5 effect-three.lights.light-object.beam */
type LightBeam = Pick<IesSpotLightOptions, "colorNode" | "iesMap" | "map"> &
  Pick<ProjectorLightOptions, "aspect">;

/** @hime5 effect-three.lights.light-object.shadow */
type MutableShadow = { -readonly [Key in keyof ShadowConfig]: ShadowConfig[Key] };

/** @hime5 effect-three.lights.light-object.numbers */
interface LightNumbers {
  intensity: number;
  distance: number;
  decay: number;
  angle: number;
  penumbra: number;
  width: number;
  height: number;
}

/** @hime5 effect-three.lights.light-object.options */
export interface LightObjectOptions extends NodeOptions, Readonly<Partial<LightNumbers>> {
  readonly color?: LightColorInput;
  readonly groundColor?: LightColorInput;
  readonly shCoefficients?: readonly number[];
  readonly shadow?: ShadowConfigOptions;
  readonly beam?: LightBeam;
}

/** @hime5 effect-three.lights.light-object.handle */
export interface LightObject extends SceneNode, LightNumbers {
  readonly lightKind: LightKind;
  readonly color: LightColor;
  readonly groundColor: LightColor;
  power: number;
  target: SceneNode;
  shadow: MutableShadow;
  shCoefficients: readonly number[];
  beam: LightBeam;
  readonly clone: (recursive?: boolean) => LightObject;
  readonly toDescriptor: () => LightDescriptor;
}

/** @hime5 effect-three.lights.light-object.light-writer */
type LightWriter = (base: Partial<LightDescriptor>, beam: LightBeam) => LightDescriptor;

/** @hime5 effect-three.lights.light-object.turns */
const SPHERE_TURNS = 4;

/** @hime5 effect-three.lights.light-object.forward */
const FORWARD: Vec3 = vec3(NOTHING, NOTHING, FLIPPED);

/** @hime5 effect-three.lights.light-object.upward */
const UPWARD: Vec3 = vec3(NOTHING, WHOLE, NOTHING);

/** @hime5 effect-three.lights.light-object.raised-kinds */
const RAISED_KINDS = new Set<LightKind>(["directional", "hemisphere", "spot"]);

const initialPlace = (kind: LightKind): Vec3 => {
  if (RAISED_KINDS.has(kind)) {
    return UPWARD;
  }
  return vec3(NOTHING, NOTHING, NOTHING);
};

const numbersOf = ({
  intensity,
  distance,
  decay,
  angle,
  penumbra,
  width,
  height,
}: Readonly<LightNumbers>): LightNumbers => ({
  intensity,
  distance,
  decay,
  angle,
  penumbra,
  width,
  height,
});

/** @hime5 effect-three.lights.light-object.light-source */
type LightSource = Readonly<
  LightNumbers &
    Pick<LightObject, "beam" | "color" | "groundColor" | "shCoefficients" | "target"> & {
      readonly shadow: Readonly<MutableShadow>;
    }
>;

class LightObjectImpl extends objectClass() implements LightObject {
  public readonly lightKind: LightKind;
  public readonly color: LightColor;
  public readonly groundColor: LightColor;
  public intensity = WHOLE;
  public distance = NOTHING;
  public decay = NOTHING;
  public angle = NOTHING;
  public penumbra = NOTHING;
  public width = WHOLE;
  public height = WHOLE;
  public target: SceneNode = createObject3D();
  public shadow: MutableShadow;
  public shCoefficients: readonly number[];
  public beam: LightBeam;
  readonly #write: LightWriter;

  public constructor(write: LightWriter, options: LightObjectOptions) {
    const { kind, ...defaults } = write({}, {});
    super("light", { position: initialPlace(kind), ...options });
    this.#write = write;
    this.lightKind = kind;
    this.color = createColor(options.color);
    this.groundColor = createColor(options.groundColor);
    this.shCoefficients = options.shCoefficients ?? defaults.shCoefficients;
    this.shadow = { ...shadowConfig(options.shadow) };
    this.beam = options.beam ?? {};
    Object.assign(this, numbersOf({ ...defaults, ...options }));
  }

  #brightArea(): number {
    if (this.lightKind === "point") {
      return SPHERE_TURNS * Math.PI;
    }
    if (this.lightKind === "rect-area") {
      return this.width * this.height * Math.PI;
    }
    return Math.PI;
  }

  public get power(): number {
    return this.intensity * this.#brightArea();
  }

  public set power(value: number) {
    this.intensity = value / this.#brightArea();
  }

  #aimedPoint(from: Vec3): Vec3 {
    if (this.lightKind === "rect-area") {
      return createVec3().copy(FORWARD).transformDirection(this.matrixWorld).add(from);
    }
    return createVec3().setFromMatrixPosition(this.target.matrixWorld);
  }

  public toDescriptor(): LightDescriptor {
    const position = createVec3().setFromMatrixPosition(this.matrixWorld);
    return this.#write(
      {
        ...numbersOf(this),
        id: this.uuid,
        color: this.color.toImmutable(),
        groundColor: this.groundColor.toImmutable(),
        position: position.toImmutable(),
        target: this.#aimedPoint(position),
        up: createVec3().copy(UPWARD).transformDirection(this.matrixWorld),
        shCoefficients: this.shCoefficients,
        shadow: { ...this.shadow, enabled: this.castShadow },
      },
      this.beam,
    );
  }

  #copyLight(source: LightSource): void {
    Object.assign(this, numbersOf(source));
    this.color.copy(source.color);
    this.groundColor.copy(source.groundColor);
    this.shCoefficients = source.shCoefficients;
    this.shadow = { ...source.shadow };
    this.beam = source.beam;
    this.target = source.target.clone();
  }

  public override copy(source: CopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof LightObjectImpl) {
      this.#copyLight(source);
    }
    return this;
  }

  public override clone(recursive = true): LightObject {
    return new LightObjectImpl(this.#write, {}).copy(this, recursive);
  }
}

const lightMaker =
  (write: LightWriter) =>
  (options: LightObjectOptions = {}): LightObject =>
    new LightObjectImpl(write, options);

export const createAmbientLight = lightMaker(ambientLight);

export const createHemisphereLight = lightMaker(hemisphereLight);

export const createDirectionalLight = lightMaker(directionalLight);

export const createPointLight = lightMaker(pointLight);

export const createRectAreaLight = lightMaker(rectAreaLight);

export const createLightProbe = lightMaker(lightProbe);

export const createSpotLight = lightMaker((base, beam) => iesSpotLight({ ...base, ...beam }));

export const createProjectorLight = lightMaker((base, beam) =>
  projectorLight({ ...base, ...beam }),
);
