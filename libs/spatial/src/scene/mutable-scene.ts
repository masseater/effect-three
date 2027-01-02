import type { quatFromEuler } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import type { MutableObject3D, ObjectCopySource, SceneNodeBaseOptions } from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

type EnvironmentRotation = Parameters<typeof quatFromEuler>[0];

/** @hime5 effect-three.scene.mutable-scene.no-turn */
const NO_TURN: EnvironmentRotation = { x: 0, y: 0, zz: 0, order: "XYZ" };

/** @hime5 effect-three.scene.mutable-scene.options */
export interface SceneHandleOptions extends SceneNodeBaseOptions {
  readonly background?: unknown;
  readonly backgroundNode?: unknown;
  readonly backgroundBlurriness?: number;
  readonly backgroundIntensity?: number;
  readonly backgroundRotation?: EnvironmentRotation;
  readonly environment?: unknown;
  readonly environmentIntensity?: number;
  readonly environmentRotation?: EnvironmentRotation;
  readonly fog?: unknown;
  readonly fogNode?: unknown;
  readonly overrideMaterial?: unknown;
}

/** @hime5 effect-three.scene.mutable-scene.handle */
export interface MutableScene extends MutableObject3D {
  background: Option.Option<unknown>;
  backgroundNode: Option.Option<unknown>;
  backgroundBlurriness: number;
  backgroundIntensity: number;
  backgroundRotation: EnvironmentRotation;
  environment: Option.Option<unknown>;
  environmentIntensity: number;
  environmentRotation: EnvironmentRotation;
  fog: Option.Option<unknown>;
  fogNode: Option.Option<unknown>;
  overrideMaterial: Option.Option<unknown>;
  readonly clone: (recursive?: boolean) => MutableScene;
}

const backdropOf = (
  options: SceneHandleOptions,
): Pick<
  MutableScene,
  | "background"
  | "backgroundBlurriness"
  | "backgroundIntensity"
  | "backgroundNode"
  | "backgroundRotation"
> => ({
  background: Option.fromUndefinedOr(options.background),
  backgroundNode: Option.fromUndefinedOr(options.backgroundNode),
  backgroundBlurriness: options.backgroundBlurriness ?? NOTHING,
  backgroundIntensity: options.backgroundIntensity ?? WHOLE,
  backgroundRotation: options.backgroundRotation ?? NO_TURN,
});

class MutableSceneImpl extends MutableObject3DBase implements MutableScene {
  public background: Option.Option<unknown>;
  public backgroundNode: Option.Option<unknown>;
  public backgroundBlurriness: number;
  public backgroundIntensity: number;
  public backgroundRotation: EnvironmentRotation;
  public environment: Option.Option<unknown>;
  public environmentIntensity: number;
  public environmentRotation: EnvironmentRotation;
  public fog: Option.Option<unknown>;
  public fogNode: Option.Option<unknown>;
  public overrideMaterial: Option.Option<unknown>;

  public constructor(options: SceneHandleOptions = {}) {
    super("scene", options);
    ({
      background: this.background,
      backgroundNode: this.backgroundNode,
      backgroundBlurriness: this.backgroundBlurriness,
      backgroundIntensity: this.backgroundIntensity,
      backgroundRotation: this.backgroundRotation,
    } = backdropOf(options));
    this.environment = Option.fromUndefinedOr(options.environment);
    this.environmentIntensity = options.environmentIntensity ?? WHOLE;
    this.environmentRotation = options.environmentRotation ?? NO_TURN;
    this.fog = Option.fromUndefinedOr(options.fog);
    this.fogNode = Option.fromUndefinedOr(options.fogNode);
    this.overrideMaterial = Option.fromUndefinedOr(options.overrideMaterial);
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableSceneImpl) {
      ({
        background: this.background,
        backgroundNode: this.backgroundNode,
        backgroundBlurriness: this.backgroundBlurriness,
        backgroundIntensity: this.backgroundIntensity,
        backgroundRotation: this.backgroundRotation,
        environment: this.environment,
        environmentIntensity: this.environmentIntensity,
        environmentRotation: this.environmentRotation,
        fog: this.fog,
        fogNode: this.fogNode,
        overrideMaterial: this.overrideMaterial,
      } = source);
    }
    return this;
  }

  public override clone(recursive = true): MutableScene {
    return new MutableSceneImpl().copy(this, recursive);
  }
}

export const createSceneHandle = (options: SceneHandleOptions = {}): MutableScene =>
  new MutableSceneImpl(options);
