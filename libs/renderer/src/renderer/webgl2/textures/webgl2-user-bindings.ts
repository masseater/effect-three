import { MAT3_SIZE, MAT4_SIZE, NOTHING, VEC2_SIZE, X_OFFSET } from "@effect-three/numbers";
import {
  Array as EffArray,
  Option,
  Predicate,
  Record as EffRecord,
  String as EffString,
} from "effect";

import { flattenTslUniformValue } from "#/renderer/frame-state/index.ts";
import type { UserTextureBinding, UserUniformBinding } from "#/renderer/surface-nodes/index.ts";
import type { RenderTargetHandle, TextureFormat } from "#/types.ts";

/** @hime5 effect-three.renderer.webgl2-tex-region.uniform-uploader */
type GlUniformUploader = (
  gl: WebGL2RenderingContext,
  loc: WebGLUniformLocation,
  nums: readonly number[],
) => void;

const toI32 = (nums: readonly number[]): Int32Array =>
  Int32Array.from(nums, (val) => Math.trunc(val));

const toU32 = (nums: readonly number[]): Uint32Array =>
  Uint32Array.from(nums, (val) => Math.max(NOTHING, Math.trunc(val)));

const padF32 = (nums: readonly number[], minLen: number): Float32Array => {
  const padded = new Float32Array(Math.max(minLen, nums.length));
  padded.set(nums);
  return padded;
};

/** @hime5 effect-three.renderer.webgl2-tex-region.uniform-uploaders */
const GL_UNIFORM_UPLOADERS: Readonly<Record<string, GlUniformUploader>> = {
  int: (gl, loc, nums) => {
    gl.uniform1iv(loc, toI32(nums));
  },
  bool: (gl, loc, nums) => {
    gl.uniform1iv(loc, toI32(nums));
  },
  uint: (gl, loc, nums) => {
    gl.uniform1uiv(loc, toU32(nums));
  },
  ivec2: (gl, loc, nums) => {
    gl.uniform2iv(loc, toI32(nums));
  },
  uvec2: (gl, loc, nums) => {
    gl.uniform2uiv(loc, toU32(nums));
  },
  uvec3: (gl, loc, nums) => {
    gl.uniform3uiv(loc, toU32(nums));
  },
  vec2: (gl, loc, nums) => {
    gl.uniform2fv(loc, Float32Array.from(nums));
  },
  vec3: (gl, loc, nums) => {
    gl.uniform3fv(loc, Float32Array.from(nums));
  },
  vec4: (gl, loc, nums) => {
    gl.uniform4fv(loc, Float32Array.from(nums));
  },
  mat3: (gl, loc, nums) => {
    gl.uniformMatrix3fv(loc, false, padF32(nums, MAT3_SIZE));
  },
  mat4: (gl, loc, nums) => {
    gl.uniformMatrix4fv(loc, false, padF32(nums, MAT4_SIZE));
  },
};

export const bindGlUserUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  uniforms: readonly UserUniformBinding[],
): WebGLProgram => {
  for (const entry of uniforms) {
    const loc = gl.getUniformLocation(program, entry.name);
    if (Predicate.isNotNull(loc)) {
      const baseType = EffString.replace("[]", "")(entry.type);
      const nums = flattenTslUniformValue(entry.readValue());
      const uploader = EffRecord.get(GL_UNIFORM_UPLOADERS, baseType);
      if (Option.isSome(uploader)) {
        uploader.value(gl, loc, nums);
      } else {
        gl.uniform1fv(loc, Float32Array.from(nums));
      }
    }
  }
  return program;
};

const targetForUserTexKind = (
  gl: WebGL2RenderingContext,
  kind: UserTextureBinding["kind"],
): number => {
  if (kind === "2d-array") {
    return gl.TEXTURE_2D_ARRAY;
  }
  if (kind === "3d") {
    return gl.TEXTURE_3D;
  }
  if (kind === "cube" || kind === "cube-compare") {
    return gl.TEXTURE_CUBE_MAP;
  }
  return gl.TEXTURE_2D;
};

const setUserTexUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; unit: number; topDown: boolean }>,
): void => {
  const loc = gl.getUniformLocation(program, spec.name);
  if (Predicate.isNotNull(loc)) {
    gl.uniform1i(loc, spec.unit);
  }
  const topDownLoc = gl.getUniformLocation(program, `uTopDown_${spec.name}`);
  if (Predicate.isNotNull(topDownLoc)) {
    gl.uniform1f(topDownLoc, Number(spec.topDown));
  }
};

const bindSingleUserTex = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    entry: UserTextureBinding;
    unit: number;
    texOpt: Option.Option<WebGLTexture>;
    whiteTexture: Option.Option<WebGLTexture>;
    isTargetTexture: (texture: WebGLTexture) => boolean;
  }>,
): void => {
  const glTarget = targetForUserTexKind(gl, spec.entry.kind);
  gl.activeTexture(gl.TEXTURE0 + spec.unit);
  if (Option.isSome(spec.texOpt)) {
    gl.bindTexture(glTarget, spec.texOpt.value);
    if (spec.entry.kind === "depth-compare" || spec.entry.kind === "cube-compare") {
      gl.texParameteri(glTarget, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    }
  } else if (glTarget === gl.TEXTURE_2D && Option.isSome(spec.whiteTexture)) {
    gl.bindTexture(gl.TEXTURE_2D, spec.whiteTexture.value);
  }
  setUserTexUniforms(gl, program, {
    name: spec.entry.name,
    unit: spec.unit,
    topDown: Option.exists(spec.texOpt, spec.isTargetTexture),
  });
};

export const bindGlUserTextures = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    textures: readonly UserTextureBinding[];
    resolveTexture: (raw: unknown) => Option.Option<WebGLTexture>;
    whiteTexture: Option.Option<WebGLTexture>;
    isTargetTexture: (texture: WebGLTexture) => boolean;
  }>,
): void => {
  gl.activeTexture(gl.TEXTURE0 + VEC2_SIZE);
  const resolved = EffArray.map((entry: UserTextureBinding) => ({
    entry,
    texOpt: spec.resolveTexture(entry.getTexture()),
  }))(spec.textures);
  for (const [idx, { entry, texOpt }] of resolved.entries()) {
    bindSingleUserTex(gl, program, {
      entry,
      unit: VEC2_SIZE + idx,
      texOpt,
      whiteTexture: spec.whiteTexture,
      isTargetTexture: spec.isTargetTexture,
    });
  }
};

export const resolveGlRtReadFormat = (target: RenderTargetHandle): TextureFormat => {
  const firstAtt = target.attachments[X_OFFSET];
  if (Predicate.isNotUndefined(firstAtt)) {
    return firstAtt.format;
  }
  return target.format;
};
