export {
  compileHookInput,
  extractAttachedStatements,
  extractAttachedUpdates,
  extractHookAstNode,
  extractMrtNormalHook,
  extractMrtNormalHookInput,
  isRawHook,
  isTslHookValue,
  readHookExpr,
  resolveFogHookOption,
  resolveSetupHookOption,
  resolveStageHook,
} from "./material-tsl-hooks.ts";
export type { HookStage, ObjectUpdateCallback } from "./material-tsl-hooks.ts";
export type { ShaderDialect, TslAstParam, TslStatementLike } from "./material-tsl-stmts.ts";
export {
  WGSL_DRAW_UNIFORM_HEADER,
  WGSL_MATERIAL_UNIFORM_STRUCT,
  finishGlslBody,
  finishWgslBody,
  glslExtraVertInputs,
  isAstNode,
  wgslDrawHeader,
} from "./material-tsl-stmts.ts";
export {
  glslReadHelpers,
  glslReadType,
  isPairTexture,
  isSingleChannelTexture,
  readsIntegers,
  texelRead,
  wgslReadHelpers,
  wgslReadType,
} from "./texel-reads.ts";
export type { TexelRead } from "./texel-reads.ts";
export type { VaryingBlend, VaryingSourceKind } from "./varying-lines.ts";
export {
  glslFragVaryingLocals,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
  wgslBlend,
} from "./varying-lines.ts";
