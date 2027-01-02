import { createBox3, createSphere } from "@effect-three/math/math";
import { Option } from "effect";

import { Identified } from "#/identified.ts";
import type { MutableBox3, MutableSphere } from "#/math-types.ts";

import type { GeometryHandleInit } from "./contract.ts";

export class BoundedGeometry extends Identified {
  public boundingBox: Option.Option<MutableBox3> = Option.none();
  public boundingSphere: Option.Option<MutableSphere> = Option.none();

  protected adoptBounds({
    boundingBox = Option.none(),
    boundingSphere = Option.none(),
  }: Pick<GeometryHandleInit, "boundingBox" | "boundingSphere">): void {
    this.boundingBox = boundingBox.pipe(Option.map(({ min, max }) => createBox3(min, max)));
    this.boundingSphere = boundingSphere.pipe(
      Option.map(({ center, radius }) => createSphere(center, radius)),
    );
  }
}
