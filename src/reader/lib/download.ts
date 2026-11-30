import type { CatalogItem } from "./catalog";

export function fileNameForSave(title: unknown, path: unknown): string {
  const raw = String(title || "").trim();
  if (raw && /\.[A-Za-z0-9]{1,8}$/.test(raw)) {
    return raw.replace(/[\\/:*?"<>|]/g, "_");
  }
  const fromPath = String(path || "").split("/").pop() || "";
  const cleaned = (raw || fromPath || "download").replace(/[\\/:*?"<>|]/g, "_");
  if (/\.[A-Za-z0-9]{1,8}$/.test(cleaned)) {
    return cleaned;
  }
  const extMatch = fromPath.match(/(\.[A-Za-z0-9]{1,8})$/);
  const ext = extMatch?.[1] ?? "";
  return cleaned + ext;
}

export function buildSaveAsUrl(item: Pick<CatalogItem, "title" | "path">): string {
  const filename = fileNameForSave(item.title, item.path);
  return "/_stall/save-as?path=" + encodeURIComponent(item.path) + "&name=" + encodeURIComponent(filename);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isTypingTargetValue(value: unknown): value is { tagName: string; isContentEditable?: unknown } {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.tagName === "string" && value.tagName.length > 0;
}

export function isTypingTarget(event: KeyboardEvent): boolean {
  const target: unknown = event.target;
  if (!isTypingTargetValue(target)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable === true;
}
