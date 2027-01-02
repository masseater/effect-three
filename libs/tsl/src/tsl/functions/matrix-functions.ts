import { W_OFFSET, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslFloat, tslMat3, tslMat4, tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslExpr, Vec3Expr, Vec4Expr } from "#/tsl/fluent/index.ts";
import { tslCross, tslDot } from "#/tsl/math-fluent.ts";
import { tslFn } from "#/tsl/scope.ts";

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
  tslVec4(matrix.element(X_OFFSET)).toVar(),
  tslVec4(matrix.element(Y_OFFSET)).toVar(),
  tslVec4(matrix.element(Z_OFFSET)).toVar(),
  tslVec4(matrix.element(W_OFFSET)).toVar(),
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
  const first = narrowColumn(matrix, X_OFFSET);
  const second = narrowColumn(matrix, Y_OFFSET);
  const third = narrowColumn(matrix, Z_OFFSET);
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
      flipNarrow(
        narrowColumn(mat, X_OFFSET),
        narrowColumn(mat, Y_OFFSET),
        narrowColumn(mat, Z_OFFSET),
      ),
    wide: (mat) => flipWide(wideColumns(mat)),
  });

export const tslInverse = (matrix: TslInput): TslExpr<TslTypeTag> =>
  byWidth(matrix, { narrow: invertNarrow, wide: invertWide });

export const tslDeterminant = (matrix: TslInput): TslExpr<"float"> =>
  tslFloat(
    byWidth(matrix, {
      narrow: (mat) =>
        tslDot(
          tslCross(narrowColumn(mat, X_OFFSET), narrowColumn(mat, Y_OFFSET)),
          narrowColumn(mat, Z_OFFSET),
        ),
      wide: wideDeterminant,
    }),
  );
