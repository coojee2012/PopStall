const FONT_SIZE_KEY = "popstall-read-size";
const PAPER_KEY = "popstall-paper";

export type PaperMode = "day" | "night" | "green";

export function chapterKey(stallTitle: string): string {
  return "popstall-chapter:" + stallTitle;
}

export function pageKey(stallTitle: string, path: string): string {
  return "popstall-page:" + stallTitle + ":" + path;
}

export function readFontSize(): number {
  try {
    const parsed = Number(localStorage.getItem(FONT_SIZE_KEY) || "18");
    const size = Number.isFinite(parsed) ? parsed : 18;
    return Math.min(28, Math.max(16, size));
  } catch {
    return 18;
  }
}

export function writeFontSize(size: number): void {
  try {
    localStorage.setItem(FONT_SIZE_KEY, String(size));
  } catch {
    return;
  }
}

export function readPaper(): PaperMode {
  try {
    const raw = localStorage.getItem(PAPER_KEY);
    if (raw === "night") {
      return "night";
    }
    if (raw === "green") {
      return "green";
    }
    return "day";
  } catch {
    return "day";
  }
}

export function writePaper(mode: PaperMode): void {
  try {
    localStorage.setItem(PAPER_KEY, mode);
  } catch {
    return;
  }
}

export function readRememberedChapter(stallTitle: string): string | null {
  try {
    return localStorage.getItem(chapterKey(stallTitle));
  } catch {
    return null;
  }
}

export function writeRememberedChapter(stallTitle: string, path: string): void {
  try {
    localStorage.setItem(chapterKey(stallTitle), path);
  } catch {
    return;
  }
}

export function readPage(key: string): number {
  try {
    const parsed = Number(localStorage.getItem(key) || "0");
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export function writePage(key: string, index: number): void {
  try {
    localStorage.setItem(key, String(index));
  } catch {
    return;
  }
}
