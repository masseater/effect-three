import { STEP } from "@effect-three/numbers";

export const surfaceGridCorners = (rows: number, cols: number): readonly number[] => {
  const stride = cols + STEP;
  const indices: number[] = [];
  for (let row = 0; row < rows; row += STEP) {
    for (let col = 0; col < cols; col += STEP) {
      const near = row * stride + col;
      const far = near + stride;
      indices.push(near, near + STEP, far, near + STEP, far + STEP, far);
    }
  }
  return indices;
};
