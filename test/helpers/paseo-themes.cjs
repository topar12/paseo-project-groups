/**
 * The built-in themes of Paseo 0.22.4: what a plugin gets, plus the `sidebar` background and the
 * `hover` and `selected` row fills of the app's own sidebar, which a plugin does not get.
 */
const light = {
  sidebar: "#f4f4f5", hover: "#e5e5e6", selected: "#d4d4d5",
  colors: {
    surface0: "#ffffff", surface1: "#fafafa", surface2: "#f4f4f5", border: "rgba(26, 26, 30, 0.063)",
    foreground: "#1a1a1e", foregroundMuted: "#71717a", accent: "#20744A", accentForeground: "#ffffff",
    statusSuccess: "#3e704a", statusWarning: "#7b5d39", statusDanger: "#9d433b",
  },
};
const status = { statusSuccess: "#6cb17b", statusWarning: "#c09664", statusDanger: "#d8847b" };
const dark = (sidebar, hover, selected, [surface0, surface1, surface2], foregroundMuted, accent, colors = {}) => ({
  sidebar, hover, selected,
  colors: {
    surface0, surface1, surface2, border: "rgba(250, 250, 250, 0.035)", foreground: "#fafafa", foregroundMuted,
    accent, accentForeground: "#ffffff", ...status, ...colors,
  },
});
const themes = {
  light,
  dark: dark("#141716", "#1f2120", "#282a29", ["#181B1A", "#1E2120", "#272A29"], "#A1A5A4", "#20744A"),
  zinc: dark("#131316", "#1e1e20", "#272729", ["#18181b", "#1f1f22", "#27272a"], "#a1a1aa", "#e4e4e7", {
    accentForeground: "#18181b",
  }),
  midnight: dark("#121420", "#1d1e27", "#27282f", ["#161820", "#1c1e27", "#252731"], "#9a9db0", "#3b6fcf"),
  claude: dark("#1a1918", "#232222", "#2c2b2b", ["#1f1f1e", "#262523", "#2f2d2b"], "#ada9a5", "#d97757"),
  ghostty: dark("#21252d", "#2a2d33", "#32353a", ["#282c34", "#2f333d", "#383c48"], "#c8ccd8", "#3570e0", {
    border: "rgba(250, 250, 250, 0.031)",
  }),
  nikus: dark("#222222", "#2a2a29", "#333231", ["#222222", "#262626", "#2f2e2c"], "#9b968c", "#e1cd81", {
    border: "rgba(218, 215, 203, 0.039)", foreground: "#dad7cb", accentForeground: "#1e1d1b",
  }),
  pureBlack: dark("#000000", "#111111", "#1d1d1d", ["#000000", "#0a0a0a", "#181818"], "#a1a1aa", "#20744A", {
    border: "rgba(250, 250, 250, 0.059)",
  }),
};

function parse(color) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const value = parseInt(hex[1], 16);
    return [value >> 16, (value >> 8) & 255, value & 255, 1];
  }
  const [r, g, b, a = 1] = /^rgba?\(([^)]+)\)$/.exec(color)[1].split(",").map(Number);
  return [r, g, b, a];
}

/** The color seen when `color` is painted over an opaque `ground`. */
function over(color, ground) {
  const top = parse(color);
  const bottom = parse(ground);
  const mix = (index) => Math.round(top[index] * top[3] + bottom[index] * (1 - top[3]));
  return "#" + [0, 1, 2].map((index) => mix(index).toString(16).padStart(2, "0")).join("");
}

/** WCAG contrast of `color` painted over an opaque `ground`: 1 is invisible, 21 is black on white. */
function contrast(color, ground) {
  const luminance = (value) => {
    const [r, g, b] = parse(value).map((part) =>
      part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [luminance(over(color, ground)), luminance(ground)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

module.exports = { themes, over, contrast };
