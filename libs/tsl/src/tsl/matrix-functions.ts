import { ONE, THREE, TWO, ZERO } from "@effect-three/numbers";

import type { TslTypeTag } from "#/types.ts";

import type { TslInput } from "./coerce.ts";
import { ensureFluent, tslFloat, tslMat3, tslMat4, tslVec3, tslVec4 } from "./constructors.ts";
import type { TslExpr, Vec3Expr, Vec4Expr } from "./fluent-types.ts";
import { tslCross, tslDot } from "./math-fluent.ts";
import { tslFn } from "./scope.ts";

/** @hime5 effect-three.tsl.matrix-functions.by-width */
interface WidthRules {
  readonly narrow: (matrix: TslExpr<TslTypeTag>) => TslExpr<TslTypeTag>;
  readonly wide: (matrix: TslExpr<TslTypeTag>) => TslExpr<TslTypeTag>;
}

const flipNarrow = (first: Vec3Expr, second: Vec3Expr, third: Vec3Expr): TslExpr<"mat3"> =>
  tslMat3(
    tslVec3(first.x, second.x, third.x),
    tslVec3(first.y, second.y, third.y),
    tslVec3(first.zz, second.zz, third.zz),
  );

/** @hime5 effect-three.tsl.matrix-functions.wide-columns */
type WideColumns = readonly [Vec4Expr, Vec4Expr, Vec4Expr, Vec4Expr];

const flipWide = ([first, second, third, fourth]: WideColumns): TslExpr<"mat4"> =>
  tslMat4(
    tslVec4(first.x, second.x, third.x, fourth.x),
    tslVec4(first.y, second.y, third.y, fourth.y),
    tslVec4(first.zz, second.zz, third.zz, fourth.zz),
    tslVec4(first.ww, second.ww, third.ww, fourth.ww),
  );

const narrowColumn = (matrix: TslExpr<TslTypeTag>, index: number): Vec3Expr =>
  tslVec3(matrix.element(index)).toVar();

const wideColumns = (matrix: TslExpr<TslTypeTag>): WideColumns => [
  tslVec4(matrix.element(ZERO)).toVar(),
  tslVec4(matrix.element(ONE)).toVar(),
  tslVec4(matrix.element(TWO)).toVar(),
  tslVec4(matrix.element(THREE)).toVar(),
];

/** @hime5 effect-three.tsl.matrix-functions.column-pair */
interface ColumnPair {
  readonly cross: Vec3Expr;
  readonly blend: Vec3Expr;
}

const pairColumns = (left: Vec4Expr, right: Vec4Expr): ColumnPair => ({
  cross: tslCross(left.xyz, right.xyz).toVar(),
  blend: tslVec3(left.xyz.mul(right.ww).sub(right.xyz.mul(left.ww))).toVar(),
});

const pairDeterminant = (low: ColumnPair, high: ColumnPair): TslExpr<"float"> =>
  tslFloat(tslDot(low.cross, high.blend).add(tslDot(high.cross, low.blend)));

const cofactorRow = (
  column: Vec4Expr,
  { cross, blend }: ColumnPair,
  scale: TslExpr<"float">,
): Vec4Expr => {
  const along = tslCross(column.xyz, blend).add(cross.mul(column.ww));
  return tslVec4(tslVec4(along, tslDot(column.xyz, cross).negate()).mul(scale)).toVar();
};

const invertNarrow = (matrix: TslExpr<TslTypeTag>): TslExpr<"mat3"> => {
  const first = narrowColumn(matrix, ZERO);
  const second = narrowColumn(matrix, ONE);
  const third = narrowColumn(matrix, TWO);
  const facing = tslCross(first, second).toVar();
  const scale = tslDot(facing, third).reciprocal().toVar();
  return flipNarrow(
    tslVec3(tslCross(second, third).mul(scale)),
    tslVec3(tslCross(third, first).mul(scale)),
    tslVec3(facing.mul(scale)),
  );
};

const invertWide = (matrix: TslExpr<TslTypeTag>): TslExpr<"mat4"> => {
  const [first, second, third, fourth] = wideColumns(matrix);
  const low = pairColumns(first, second);
  const high = pairColumns(third, fourth);
  const scale = tslFloat(pairDeterminant(low, high).reciprocal()).toVar();
  const flipped = tslFloat(scale.negate()).toVar();
  return flipWide([
    cofactorRow(second, high, scale),
    cofactorRow(first, high, flipped),
    cofactorRow(fourth, low, scale),
    cofactorRow(third, low, flipped),
  ]);
};

const wideDeterminant = (matrix: TslExpr<TslTypeTag>): TslExpr<"float"> => {
  const [first, second, third, fourth] = wideColumns(matrix);
  return pairDeterminant(pairColumns(first, second), pairColumns(third, fourth));
};

const byWidth = (input: TslInput, { narrow, wide }: WidthRules): TslExpr<TslTypeTag> => {
  const matrix = ensureFluent(input);
  return tslFn(() => {
    if (matrix.type === "mat3") {
      return narrow(matrix);
    }
    return wide(matrix);
  })();
};

export const tslTranspose = (matrix: TslInput): TslExpr<TslTypeTag> =>
  byWidth(matrix, {
    narrow: (mat) =>
      flipNarrow(narrowColumn(mat, ZERO), narrowColumn(mat, ONE), narrowColumn(mat, TWO)),
    wide: (mat) => flipWide(wideColumns(mat)),
  });

export const tslInverse = (matrix: TslInput): TslExpr<TslTypeTag> =>
  byWidth(matrix, { narrow: invertNarrow, wide: invertWide });

export const tslDeterminant = (matrix: TslInput): TslExpr<"float"> =>
  tslFloat(
    byWidth(matrix, {
      narrow: (mat) =>
        tslDot(tslCross(narrowColumn(mat, ZERO), narrowColumn(mat, ONE)), narrowColumn(mat, TWO)),
      wide: wideDeterminant,
    }),
  );
