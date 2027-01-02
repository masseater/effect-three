import { colorFromHex, colorToHex } from "@effect-three/math/math";
import type { quatFromEuler, vec3 } from "@effect-three/math/math";
import type { standardMaterial } from "@effect-three/shading/materials";
import { Schema, SchemaTransformation } from "effect";

type Color = ReturnType<typeof colorFromHex>;

type Turn = Parameters<typeof quatFromEuler>[0];

type Point = ReturnType<typeof vec3>;

type Scale = ReturnType<typeof standardMaterial>["normalScale"];

/** @hime5 effect-three.io.scene-json.values.color */
const ColorSchema = Schema.Struct({
  red: Schema.Finite,
  green: Schema.Finite,
  blue: Schema.Finite,
});

/** @hime5 effect-three.io.scene-json.values.hex-color */
export const HexColor = Schema.Finite.pipe(
  Schema.decodeTo(
    ColorSchema,
    SchemaTransformation.transform({
      decode: (hex: number): Color => colorFromHex(hex),
      encode: (value: Color): number => colorToHex(value),
    }),
  ),
);

/** @hime5 effect-three.io.scene-json.values.scale */
export const ScalePair = Schema.Union([
  Schema.Tuple([Schema.Finite, Schema.Finite]),
  Schema.Finite,
]).pipe(
  Schema.decodeTo(
    Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
    SchemaTransformation.transform({
      decode: (source: number | readonly [number, number]): Scale => {
        if (typeof source === "number") {
          return { x: source, y: source };
        }
        const [x, y] = source;
        return { x, y };
      },
      encode: ({ x, y }: Scale): number | readonly [number, number] => [x, y],
    }),
  ),
);

/** @hime5 effect-three.io.scene-json.values.order */
const OrderSchema = Schema.Literals(["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"]);

/** @hime5 effect-three.io.scene-json.values.turn */
export const TurnList = Schema.Tuple([
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
  OrderSchema,
]).pipe(
  Schema.decodeTo(
    Schema.Struct({
      x: Schema.Finite,
      y: Schema.Finite,
      zz: Schema.Finite,
      order: OrderSchema,
    }),
    SchemaTransformation.transform({
      decode: ([x, y, zz, order]: readonly [number, number, number, Turn["order"]]): Turn => ({
        x,
        y,
        zz,
        order,
      }),
      encode: ({ x, y, zz, order }: Turn): readonly [number, number, number, Turn["order"]] => [
        x,
        y,
        zz,
        order,
      ],
    }),
  ),
);

/** @hime5 effect-three.io.scene-json.values.switch */
export const SwitchOrCount = Schema.Union([Schema.Boolean, Schema.Finite]).pipe(
  Schema.decodeTo(
    Schema.Boolean,
    SchemaTransformation.transform({
      decode: (source: boolean | number): boolean =>
        source === true || Number(source) > Number(false),
      encode: (value: boolean): boolean | number => value,
    }),
  ),
);

/** @hime5 effect-three.io.scene-json.values.plane-point */
export const PlanePoint = Schema.Tuple([Schema.Finite, Schema.Finite]).pipe(
  Schema.decodeTo(
    Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
    SchemaTransformation.transform({
      decode: ([x, y]: readonly [number, number]): Scale => ({ x, y }),
      encode: ({ x, y }: Scale): readonly [number, number] => [x, y],
    }),
  ),
);

/** @hime5 effect-three.io.scene-json.values.space-point */
export const SpacePoint = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]).pipe(
  Schema.decodeTo(
    Schema.Struct({ x: Schema.Finite, y: Schema.Finite, zz: Schema.Finite }),
    SchemaTransformation.transform({
      decode: ([x, y, zz]: readonly [number, number, number]): Point => ({ x, y, zz }),
      encode: ({ x, y, zz }: Point): readonly [number, number, number] => [x, y, zz],
    }),
  ),
);
