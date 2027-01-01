import { wordDiff, type DiffRun } from "./wordDiff";

const join = (runs: DiffRun[]) => runs.map((r) => r.text).join("");
const changed = (runs: DiffRun[]) => runs.filter((r) => r.kind !== "same").map((r) => r.text);

describe("wordDiff", () => {
  test("marks only the words that changed", () => {
    const d = wordDiff("Card payments fail for one bank", "Card payments fail for every bank");
    expect(changed(d.before)).toEqual(["one"]);
    expect(changed(d.after)).toEqual(["every"]);
  });

  test("joined, each side gives back its text", () => {
    const before = "It crashes  on submit.\nSee the log.";
    const after = "It crashes on submit for new users.\nSee the log.";
    const d = wordDiff(before, after);
    expect(join(d.before)).toBe(before);
    expect(join(d.after)).toBe(after);
  });

  test("neighbouring changed words read as one piece", () => {
    const d = wordDiff("a b c", "a x y c");
    expect(changed(d.after).map((t) => t.trim())).toEqual(["x y"]);
    expect(changed(d.before).map((t) => t.trim())).toEqual(["b"]);
  });

  test("an empty side is all added or all removed", () => {
    expect(wordDiff("", "new text").after).toEqual([{ kind: "add", text: "new text" }]);
    expect(wordDiff("old text", "").before).toEqual([{ kind: "del", text: "old text" }]);
  });

  test("a very long text is marked as changed as a whole", () => {
    const long = Array.from({ length: 700 }, (_, i) => `w${i}`).join(" ");
    const d = wordDiff(long, `${long} end`);
    expect(d.before).toEqual([{ kind: "del", text: long }]);
    expect(d.after).toEqual([{ kind: "add", text: `${long} end` }]);
  });
});
