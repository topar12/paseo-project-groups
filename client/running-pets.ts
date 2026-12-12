import type { RunningIndicator } from "../shared/settings";

export type Pet = Exclude<RunningIndicator, "spinner" | "rocket">;

// Eight drawings around the edge of a 3×3 sheet. One translated icon per row,
// with the center reserved for a standing pose when motion is reduced.
export const STRIDE = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]] as const;
const poses = [
  // hip x/y, shoulder x/y, arch, tail, back paws, front paws
  [19, 28, 44, 28, 1, "C14 28 9 24 4 26", "Q15 33 6 32 M19 28 Q15 36 11 37", "Q50 35 60 33 M44 28 Q49 36 55 37"],
  [20, 27, 44, 32, 2, "C14 26 8 21 3 22", "Q15 34 9 34 M20 27 Q16 37 16 38", "Q51 35 55 42 M44 32 Q47 37 47 43"],
  [22, 28, 43, 35, 5, "C14 28 10 17 4 20", "Q16 34 16 39 M22 28 Q24 36 25 40", "Q45 42 45 46 M43 35 Q38 42 37 46"],
  [24, 31, 41, 34, 9, "C14 30 11 19 4 23", "Q25 38 28 44 M24 31 Q32 36 33 41", "Q37 39 36 46 M41 34 Q35 38 31 39"],
  [25, 34, 40, 31, 10, "C17 36 10 26 4 29", "Q31 37 34 45 M25 34 Q34 35 37 41", "Q36 43 31 42 M40 31 Q39 38 37 38"],
  [24, 35, 41, 29, 7, "C17 40 9 31 4 35", "Q25 43 27 46 M24 35 Q31 39 32 46", "Q40 36 44 37 M41 29 Q46 33 49 37"],
  [21, 33, 43, 27, 4, "C14 39 9 37 4 36", "Q18 41 16 46 M21 33 Q22 41 23 46", "Q48 31 52 36 M43 27 Q47 35 46 38"],
  [19, 30, 44, 26, 2, "C11 34 7 36 3 32", "Q14 40 8 41 M19 30 Q18 39 14 44", "Q51 29 58 30 M44 26 Q50 31 52 36"],
  [22, 32, 42, 32, 3, "C14 34 7 32 4 27", "L20 44 M24 32 L28 43", "L45 44 M41 32 L37 43"],
] as const;

const heads = {
  cat: `<path fill-rule="evenodd" d="M-9 1 Q-11 -5 -8 -12 Q-7 -14 -2 -8 L3 -8 Q8 -15 9 -12 L10 -4 Q16 7 4 8 Q-8 11 -9 1Z
    M-6 -7L-6 -10L-3 -7Z M5 -7L7 -10L7 -6Z
    M-3 0a1.8 2.1 0 1 0 3.6 0a1.8 2.1 0 1 0 -3.6 0 M5 0a1.8 2.1 0 1 0 3.6 0a1.8 2.1 0 1 0 -3.6 0
    M2 3h3l-1.5 2Z"/>`,
  dog: `<path fill-rule="evenodd" d="M-10 2 Q-11 -9 -1 -9 Q8 -10 9 -3 L13 -2 Q15 8 3 8 Q-7 10 -10 2Z
    M1 -2a1.9 2 0 1 0 3.8 0a1.9 2 0 1 0 -3.8 0 M10 -2h3v3h-3Z"/>
    <path d="M5 6Q9 6 8 10Q5 13 4 9Z"/>`,
  rabbit: `<path fill-rule="evenodd" d="M-10 1Q-9 -10 1 -9Q10 -8 12 1Q13 9 1 9Q-10 9 -10 1Z
    M1 -1a2 2.2 0 1 0 4 0a2 2.2 0 1 0 -4 0 M9 1h3l-2 2Z"/>`,
};

function drawing(kind: Pet, index: number) {
  const [hip, y, shoulder, v, arch, tail, hind, front] = poses[index]!;
  const mid = (hip + shoulder) / 2;
  const shift = (shoulder - hip) / 6;
  const x = hip + shift;
  const u = shoulder - shift;
  const lift = kind === "rabbit" && index < 8 ? [4, 2, 0, 0, 0, 0, 2, 4][index]! : 0;
  const flap = [6, 3, 0, -3, -2, 1, 4, 7, 0][index]!;
  const line = (path: string, width: number) =>
    `<path d="${path}" stroke="currentColor" stroke-width="${width}" fill="none" stroke-linecap="round"/>`;
  const ears = kind === "rabbit"
    ? line(`M-3 -4Q-11 -7 -21 ${-15 + flap} M0 -5Q-4 -13 -10 ${-20 + flap}`, 5.5)
    : kind === "dog" ? line(`M-3 -5Q-10 -6 -15 ${-1 - flap}`, 7) : "";
  const train = kind === "rabbit" ? `<circle cx="${hip - 9}" cy="${y - 2}" r="4.5"/>`
    : kind === "dog" ? line(`M${hip} ${y} Q${hip - 12} ${y} ${hip - 13} ${y - 10 - flap}`, 5)
    : line(`M${hip} ${y} ${tail}`, 4.5);
  return `<g transform="translate(0 ${6 - lift})">
    <g transform="translate(${shift} 0)">${train}
      ${line(`M${hip} ${y} ${hind}`, kind === "rabbit" ? 7 : 5.5)}
    </g>
    <g transform="translate(${-shift} 0)">${line(`M${shoulder} ${v} ${front}`, 5)}</g>
    <path d="M${x} ${y - 7} Q${mid} ${(v + y) / 2 - 9 - arch} ${u} ${v - 7}
      C${u + 11} ${v - 4} ${u + 9} ${v + 9} ${u} ${v + 7}
      Q${mid} ${(y + v) / 2 + 4 - arch / 2} ${x} ${y + 8}
      C${x - 11} ${y + 7} ${x - 10} ${y - 5} ${x} ${y - 7}Z"/>
    <g transform="translate(${u + 6} ${v - 8}) rotate(${(v - y) * .75})">${ears}${heads[kind]}</g>
  </g>`;
}

function sheet(kind: Pet) {
  const cells = [...STRIDE, [1, 1] as const].map(([x, y], index) =>
    `<g transform="translate(${x * 64} ${y * 64})">${drawing(kind, index)}</g>`);
  return { svg: `<svg viewBox="0 0 192 192" fill="currentColor">${cells.join("")}</svg>` };
}

export const PETS = { cat: sheet("cat"), dog: sheet("dog"), rabbit: sheet("rabbit") };
