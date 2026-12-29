import type { TslAstParam } from "./material-tsl-hooks.ts";

/** @hime5 effect-three.renderer.headless-tsl.tex-ops */
const TEXTURE_OPS = new Set<string>([
  "texture",
  "texture-level",
  "texture-grad",
  "texture-array",
  "texture-cube",
  "texture-load",
  "texture-size",
  "texture-compare",
  "texture-gather",
]);

const hasChildTexSimple = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "binary") {
    return has(ast.left) || has(ast.right);
  }
  if (ast.op === "unary") {
    return has(ast.arg);
  }
  return false;
};

const hasChildTexTernary = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "ternary") {
    return has(ast.first) || has(ast.second) || has(ast.third);
  }
  if (ast.op === "select") {
    return has(ast.cond) || has(ast.whenTrue) || has(ast.whenFalse);
  }
  return false;
};

const anyHas = (nodes: readonly TslAstParam[], has: (node: TslAstParam) => boolean): boolean => {
  for (const node of nodes) {
    if (has(node)) {
      return true;
    }
  }
  return false;
};

const hasChildTexList = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "construct") {
    return anyHas(ast.parts, has);
  }
  if (ast.op === "call") {
    return anyHas(ast.args, has);
  }
  if (ast.op === "storage") {
    return has(ast.index);
  }
  return false;
};

const hasChildTexData = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "swizzle") {
    return has(ast.target);
  }
  if (ast.op === "cast") {
    return has(ast.value);
  }
  if (ast.op === "index") {
    return has(ast.target) || has(ast.index);
  }
  return hasChildTexList(ast, has);
};

const computeHasTexture = (ast: TslAstParam, cache: WeakMap<object, boolean>): boolean => {
  const visit = (child: TslAstParam): boolean =>
    cache.getOrInsertComputed(child, () => computeHasTexture(child, cache));
  return (
    TEXTURE_OPS.has(ast.op) ||
    hasChildTexSimple(ast, visit) ||
    hasChildTexTernary(ast, visit) ||
    hasChildTexData(ast, visit)
  );
};

export const hasTextureSubtree = (ast: TslAstParam, cache: WeakMap<object, boolean>): boolean =>
  cache.getOrInsertComputed(ast, () => computeHasTexture(ast, cache));
