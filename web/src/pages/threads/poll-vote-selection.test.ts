import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PollView } from "../../archive-api-types";
import { initialSelection, sameSelection, toggleSelection } from "./poll-vote-selection";

const view = (allowMultiChoices: boolean): PollView =>
  ({
    allowMultiChoices,
    options: [
      { id: 1, content: "Cỏ non", votes: 1, votedByMe: true, voters: [] },
      { id: 2, content: "Cỏ voi", votes: 0, votedByMe: false, voters: [] },
    ],
  }) as unknown as PollView;

describe("chọn phương án trên cửa sổ Bình chọn", () => {
  it("bắt đầu từ lựa chọn hiện có; chọn một thì thay, bấm lại là bỏ chọn", () => {
    const v = view(false);
    const start = initialSelection(v);
    assert.deepEqual([...start], [1]);
    assert.deepEqual([...toggleSelection(v, start, 2)], [2]);
    assert.deepEqual([...toggleSelection(v, start, 1)], []);
  });

  it("chọn nhiều thì bật / tắt từng phương án; so sánh lựa chọn không kể thứ tự", () => {
    const v = view(true);
    const both = toggleSelection(v, initialSelection(v), 2);
    assert.equal(sameSelection(both, new Set([2, 1])), true);
    assert.deepEqual([...toggleSelection(v, both, 1)], [2]);
    assert.equal(sameSelection(both, initialSelection(v)), false);
  });
});
