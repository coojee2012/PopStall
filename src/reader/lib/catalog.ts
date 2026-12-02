export type ThemeId = "image" | "music" | "video" | "novel" | "document";

export type CatalogItem = {
  title: string;
  path: string;
  size: number;
  /** Short reader-facing label. The full relative path stays in `title`. */
  label?: string;
};

export type Catalog = {
  theme: ThemeId;
  title: string;
  truncated: boolean;
  items: CatalogItem[];
};

export const CAPS: Record<ThemeId, number> = {
  image: 360,
  music: 400,
  video: 200,
  novel: 400,
  document: 200,
};

export const UNIT: Record<ThemeId, string> = {
  image: "张",
  music: "首",
  video: "个",
  novel: "篇",
  document: "份",
};

export const HINTS: Record<ThemeId, string> = {
  image: "网格是缩略图；点开看原图，可缩放拖拽，也可下载。",
  music: "点一首听；下载会弹出系统保存位置。",
  video: "点一集再播；下载会弹出系统保存位置。",
  novel: "从左边选章节。字号和纸色会记住。",
  document: "选一份打开；下载会弹出系统保存位置。",
};

const THEMES: readonly ThemeId[] = ["image", "music", "video", "novel", "document"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEMES.some((theme) => theme === value);
}

export function filterAndCap(items: CatalogItem[], query: string, theme: ThemeId): CatalogItem[] {
  const needle = query.trim().toLowerCase();
  const matched = needle
    ? items.filter((item) => `${item.title} ${item.label ?? ""}`.toLowerCase().includes(needle))
    : items;
  return matched.slice(0, CAPS[theme]);
}

export function validateCatalog(value: unknown): Catalog {
  if (!isRecord(value)) {
    throw new Error("catalog must be an object");
  }
  if (!isThemeId(value.theme)) {
    throw new Error("catalog theme is invalid");
  }
  if (!Array.isArray(value.items)) {
    throw new Error("catalog items must be an array");
  }
  const items: CatalogItem[] = value.items.map((entry: unknown) => {
    if (!isRecord(entry)) {
      throw new Error("catalog item must be an object");
    }
    const path = entry.path;
    if (typeof path !== "string" || !path.startsWith("/media/") || path.includes("..")) {
      throw new Error("catalog item path is invalid");
    }
    const size = Number(entry.size);
    return {
      title: String(entry.title || ""),
      path,
      size: Number.isFinite(size) ? size : 0,
    };
  });
  return {
    theme: value.theme,
    title: String(value.title || ""),
    truncated: Boolean(value.truncated),
    items,
  };
}

export function formatSize(bytes: unknown): string {
  const size = Number(bytes) || 0;
  if (size < 1024) {
    return size + " B";
  }
  if (size < 1048576) {
    return Math.max(1, Math.round(size / 1024)) + " KB";
  }
  if (size < 1073741824) {
    const mb = size / 1048576;
    return (mb >= 10 ? Math.round(mb) : mb.toFixed(1)) + " MB";
  }
  return (size / 1073741824).toFixed(1) + " GB";
}

export function displayName(title: unknown, maxChars?: number): string {
  const s = String(title || "").trim() || "未命名";
  const limit = maxChars || 40;
  if ([...s].length <= limit) {
    return s;
  }
  const chars = [...s];
  const extMatch = s.match(/(\.[A-Za-z0-9]{1,8})$/);
  const ext = extMatch?.[1] ?? "";
  const extLen = ext ? [...ext].length : 0;
  const budget = Math.max(10, limit - extLen - 1);
  const head = Math.ceil(budget * 0.62);
  const tail = budget - head;
  const base = ext ? chars.slice(0, chars.length - extLen) : chars;
  return base.slice(0, head).join("") + "…" + base.slice(-tail).join("") + ext;
}

// The host puts the whole relative path (folders included) into `title`. Novel
// collections often share one very long folder/book prefix, so every row used to
// look identical after ellipsizing. Build a short, distinguishing label once per
// catalogue; `title` stays intact for search, tooltips and accessibility.
const LABEL_SEPARATORS = new Set([
  "/", "\\", " ", "·", "•", "_", "、", "|", "—", "】", "）", ")", "]", "》", "」",
]);
const LEADING_NOISE = /^[\s.。、,，:：_—·•★☆|\/\\-]+/;
const TRAILING_NOISE = /[\s.。、,，:：_—·•|\/\\-]+$/;
const META_TAIL = /[（(【\[][^）)】\]]{0,60}[）)】\]]\s*$/;
const META_WORDS = /完本|完结|全本|全集|精校|校对|作者|整理|典藏|修订|下载|txt/i;

function splitTitle(title: string): string[] {
  return String(title || "").trim().split(/[\\\/]/).filter(Boolean);
}

function commonPrefixLength(rows: string[][]): number {
  const first = rows[0] ?? [];
  let count = first.length;
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    let same = 0;
    while (same < count && same < row.length && row[same] === first[same]) same += 1;
    count = same;
    if (count === 0) break;
  }
  return count;
}

/** Strip shared text only up to a clean boundary, so chapter numbers survive. */
function safePrefixCut(prefix: string): number {
  const chars = Array.from(prefix);
  let cut = 0;
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] ?? "";
    if (LABEL_SEPARATORS.has(char)) cut = index + 1;
    else if (char === "第") cut = index;
  }
  return cut >= 3 || prefix.includes("/") ? cut : 0;
}

/** Drop trailing bracket metadata such as （完本）【作者：金庸】. */
function stripMetadata(name: string): string {
  let result = name;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const match = result.match(META_TAIL);
    if (!match) break;
    if (!META_WORDS.test(match[0])) break;
    const next = result.slice(0, result.length - match[0].length).trimEnd();
    if (Array.from(next).length < 4) break;
    result = next;
  }
  return result;
}

export function shortLabels(titles: readonly string[]): string[] {
  const parts = titles.map(splitTitle);
  if (parts.length === 0) return [];

  // Drop path segments shared by every row (stall / collection / book folder),
  // but always keep the file name itself.
  const maxShared = Math.min(...parts.map((row) => Math.max(0, row.length - 1)));
  let shared = 0;
  for (let index = 0; index < maxShared; index += 1) {
    const head = parts[0]?.[index];
    if (!head || parts.some((row) => row[index] !== head)) break;
    shared = index + 1;
  }
  const joined = (row: string[], from: number) =>
    row.slice(from).join("/") || row[row.length - 1] || "";
  let names = parts.map((row) => joined(row, shared));
  // Identical file names in different folders still need their folder shown.
  while (shared > 0 && new Set(names).size < names.length) {
    shared -= 1;
    names = parts.map((row) => joined(row, shared));
  }

  const rows = names.map((name) => Array.from(name));
  const prefix = (rows[0] ?? []).slice(0, commonPrefixLength(rows)).join("");
  const start = parts.length > 1 ? safePrefixCut(prefix) : 0;
  const clean = (text: string) =>
    stripMetadata(text).replace(LEADING_NOISE, "").replace(TRAILING_NOISE, "").trim();
  return names.map((name, index) => {
    const chars = rows[index] ?? [];
    let core = clean(chars.slice(start).join(""));
    // English-style names ("Chapter 001") can leave only a digit after the cut.
    if (Array.from(core).length < 3 || !/[\p{L}\p{N}]/u.test(core)) {
      core = clean(name);
    }
    return core || name.trim() || String(titles[index] ?? "").trim();
  });
}

export function withShortLabels(catalog: Catalog): Catalog {
  const labels = shortLabels(catalog.items.map((item) => item.title));
  return {
    ...catalog,
    items: catalog.items.map((item, index) => ({
      ...item,
      label: labels[index] || item.title,
    })),
  };
}

/** Preferred label for list rows and chapter headers. */
export function itemLabel(item: CatalogItem, maxChars = 40): string {
  return displayName(item.label || item.title, maxChars);
}

export function thumbPath(mediaPath: unknown): string {
  const path = String(mediaPath || "");
  if (!path.startsWith("/media/")) {
    return path;
  }
  return "/_stall/thumb" + path;
}
