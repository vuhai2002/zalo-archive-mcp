import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyRangeToggle, rangeToToggle } from "./shift-range-selection";

const order = [1, 2, 3, 4, 5, 6];
const valueOf = (k: number) => `f${k}`;

describe("Shift + bấm chọn cả khoảng", () => {
  it("không Shift hay chưa có mốc: chỉ mục vừa bấm; có Shift: từ mốc tới mục bấm, xuôi hay ngược đều được", () => {
    assert.deepEqual(rangeToToggle(order, 2, 5, false), [5]);
    assert.deepEqual(rangeToToggle(order, null, 5, true), [5]);
    assert.deepEqual(rangeToToggle(order, 2, 5, true), [2, 3, 4, 5]);
    assert.deepEqual(rangeToToggle(order, 5, 2, true), [2, 3, 4, 5]);
    assert.deepEqual(rangeToToggle(order, 9, 3, true), [3], "mốc không còn trong danh sách");
  });

  it("cả khoảng theo trạng thái mới của mục vừa bấm: chưa chọn thì chọn hết, đang chọn thì bỏ hết", () => {
    const picked = applyRangeToggle(new Map([[2, "f2"]]), [2, 3, 4, 5], 5, valueOf);
    assert.deepEqual([...picked.keys()].sort(), [2, 3, 4, 5]);
    const cleared = applyRangeToggle(picked, [3, 4, 5], 5, valueOf);
    assert.deepEqual([...cleared.keys()], [2]);
  });
});
