/** A run of text in a word diff: the same on both sides, only in the old text, or only in the new text. */
export interface DiffRun {
  kind: "same" | "del" | "add";
  text: string;
}

const tokens = (s: string): string[] => s.split(/(\s+)/).filter((t) => t !== "");

/** Joins neighbouring runs of one kind, so that each change is one piece of text. */
function merge(runs: DiffRun[]): DiffRun[] {
  const out: DiffRun[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.kind === r.kind) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

/** Past this many tokens on a side, the diff marks the whole text as changed. */
const LIMIT = 600;

/**
 * wordDiff compares two texts word by word (a longest common subsequence
 * over words and spaces). It returns the old text and the new text as runs.
 * Joined, the runs of each side give back that text unchanged.
 */
export function wordDiff(before: string, after: string): { before: DiffRun[]; after: DiffRun[] } {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length > LIMIT || b.length > LIMIT) {
    return { before: before ? [{ kind: "del", text: before }] : [], after: after ? [{ kind: "add", text: after }] : [] };
  }
  // lcs[i][j]: the length of the longest common subsequence of a[i..] and b[j..].
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const left: DiffRun[] = [];
  const right: DiffRun[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      left.push({ kind: "same", text: a[i] });
      right.push({ kind: "same", text: b[j] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      left.push({ kind: "del", text: a[i++] });
    } else {
      right.push({ kind: "add", text: b[j++] });
    }
  }
  while (i < a.length) left.push({ kind: "del", text: a[i++] });
  while (j < b.length) right.push({ kind: "add", text: b[j++] });
  // A space between two changed words belongs to the change, so it reads as one piece.
  const soak = (runs: DiffRun[], kind: "del" | "add") =>
    runs.map((r, k) => (r.kind === "same" && /^\s+$/.test(r.text) && runs[k - 1]?.kind === kind && runs[k + 1]?.kind === kind ? { ...r, kind } : r));
  return { before: merge(soak(left, "del")), after: merge(soak(right, "add")) };
}
