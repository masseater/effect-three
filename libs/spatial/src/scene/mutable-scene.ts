import { ONE } from "@effect-three/core/numbers";
import { Option } from "effect";

import type { Color, MutableObject3D, SceneNodeBaseOptions } from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

/** @hime5 effect-three.scene.mutable-scene.options */
export interface SceneHandleOptions extends SceneNodeBaseOptions {
  readonly background?: Color;
  readonly environment?: unknown;
  readonly environmentIntensity?: number;
  readonly fogNode?: unknown;
}

/** @hime5 effect-three.scene.mutable-scene.handle */
export interface MutableScene extends MutableObject3D {
  background: Option.Option<Color>;
  environment: Option.Option<unknown>;
  environmentIntensity: number;
  fogNode: Option.Option<unknown>;
}

class MutableSceneImpl extends MutableObject3DBase implements MutableScene {
  public background: Option.Option<Color>;
  public environment: Option.Option<unknown>;
  public environmentIntensity: number;
  public fogNode: Option.Option<unknown>;

  public constructor(options: SceneHandleOptions = {}) {
    super("scene", options);
    this.background = Option.fromUndefinedOr(options.background);
    this.environment = Option.fromUndefinedOr(options.environment);
    this.environmentIntensity = options.environmentIntensity ?? ONE;
    this.fogNode = Option.fromUndefinedOr(options.fogNode);
  }
}

export const createSceneHandle = (options: SceneHandleOptions = {}): MutableScene =>
  new MutableSceneImpl(options);
