export type ThemeId = "image" | "music" | "video" | "novel" | "document";

export type CatalogItem = {
  title: string;
  path: string;
  size: number;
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
    ? items.filter((item) => String(item.title).toLowerCase().includes(needle))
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

export function thumbPath(mediaPath: unknown): string {
  const path = String(mediaPath || "");
  if (!path.startsWith("/media/")) {
    return path;
  }
  return "/_stall/thumb" + path;
}
