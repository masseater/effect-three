import { ONE, ZERO } from "@effect-three/core/numbers";
import type { quatFromEuler } from "@effect-three/math/math";
import { Option } from "effect";

import type { Color, MutableObject3D, ObjectCopySource, SceneNodeBaseOptions } from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

type EnvironmentRotation = Parameters<typeof quatFromEuler>[0];

/** @hime5 effect-three.scene.mutable-scene.no-turn */
const NO_TURN: EnvironmentRotation = { x: ZERO, y: ZERO, zz: ZERO, order: "XYZ" };

/** @hime5 effect-three.scene.mutable-scene.options */
export interface SceneHandleOptions extends SceneNodeBaseOptions {
  readonly background?: Color;
  readonly environment?: unknown;
  readonly environmentIntensity?: number;
  readonly environmentRotation?: EnvironmentRotation;
  readonly fog?: unknown;
  readonly fogNode?: unknown;
}

/** @hime5 effect-three.scene.mutable-scene.handle */
export interface MutableScene extends MutableObject3D {
  background: Option.Option<Color>;
  environment: Option.Option<unknown>;
  environmentIntensity: number;
  environmentRotation: EnvironmentRotation;
  fog: Option.Option<unknown>;
  fogNode: Option.Option<unknown>;
  readonly clone: (recursive?: boolean) => MutableScene;
}

class MutableSceneImpl extends MutableObject3DBase implements MutableScene {
  public background: Option.Option<Color>;
  public environment: Option.Option<unknown>;
  public environmentIntensity: number;
  public environmentRotation: EnvironmentRotation;
  public fog: Option.Option<unknown>;
  public fogNode: Option.Option<unknown>;

  public constructor(options: SceneHandleOptions = {}) {
    super("scene", options);
    this.background = Option.fromUndefinedOr(options.background);
    this.environment = Option.fromUndefinedOr(options.environment);
    this.environmentIntensity = options.environmentIntensity ?? ONE;
    this.environmentRotation = options.environmentRotation ?? NO_TURN;
    this.fog = Option.fromUndefinedOr(options.fog);
    this.fogNode = Option.fromUndefinedOr(options.fogNode);
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableSceneImpl) {
      this.background = source.background;
      this.environment = source.environment;
      this.environmentIntensity = source.environmentIntensity;
      this.environmentRotation = source.environmentRotation;
      this.fog = source.fog;
      this.fogNode = source.fogNode;
    }
    return this;
  }

  public override clone(recursive = true): MutableScene {
    return new MutableSceneImpl().copy(this, recursive);
  }
}

export const createSceneHandle = (options: SceneHandleOptions = {}): MutableScene =>
  new MutableSceneImpl(options);
