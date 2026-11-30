import type { CSSProperties } from "react";

import type { PaperMode } from "./lib/persist";

type Palette = {
  background: string;
  foreground: string;
  muted: string;
  border: string;
};

const PALETTES: Record<PaperMode, Palette> = {
  day: {
    background: "#faf8f5",
    foreground: "#1c1917",
    muted: "#78716c",
    border: "rgba(28, 25, 23, 0.08)",
  },
  green: {
    background: "#e9efe6",
    foreground: "#16251c",
    muted: "#4f6b58",
    border: "rgba(22, 37, 28, 0.12)",
  },
  night: {
    background: "#17140f",
    foreground: "#f5efe6",
    muted: "#c7bdb0",
    border: "rgba(245, 239, 230, 0.14)",
  },
};

export function paperStyle(paper: PaperMode): CSSProperties {
  const palette = PALETTES[paper] ?? PALETTES.day;
  return {
    backgroundColor: palette.background,
    color: palette.foreground,
    borderColor: palette.border,
  };
}

export function articleStyle(paper: PaperMode, fontSize: number): CSSProperties {
  return {
    ...paperStyle(paper),
    fontSize: `${fontSize}px`,
    lineHeight: 1.8,
  };
}
