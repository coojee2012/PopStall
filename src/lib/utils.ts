import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { localizeBackendText, t } from "../i18n";
import type { PathTrustValue } from "../types/ipc";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "操作没有完成";
}

export function errorText(error: unknown): string {
  return localizeBackendText(errorMessage(error));
}

export type RoutePathKind = "direct" | "relay" | "helper" | "unknown";

export type RouteStatusNote = {
  kind: RoutePathKind;
  label: string;
  warnings: string[];
};

type RouteStatusInput = {
  pathTrust: PathTrustValue;
  pathLabel?: string | null;
  viaHelper: boolean;
  relayOnly: boolean;
  digestVerified: boolean;
  retryCount: number;
  degraded: boolean;
};

function pathKind(value: PathTrustValue): RoutePathKind {
  const kind = typeof value === "string" ? value : value?.kind;
  if (!kind) {
    return "unknown";
  }
  const text = kind.toLowerCase();
  if (text.includes("helper")) {
    return "helper";
  }
  if (text.includes("relay")) {
    return "relay";
  }
  if (text.includes("direct") || text.includes("endtoend") || text.includes("e2e")) {
    return "direct";
  }
  return "unknown";
}

export function routeStatusNote(input: RouteStatusInput): RouteStatusNote {
  const declared = pathKind(input.pathTrust);
  const kind =
    input.viaHelper || declared === "helper"
      ? "helper"
      : input.relayOnly || declared === "relay"
        ? "relay"
        : declared === "direct"
          ? "direct"
          : "unknown";
  const label =
    kind === "helper"
      ? t("互助转发（不可信但可用）")
      : kind === "relay"
        ? t("公共中继")
        : kind === "direct"
          ? t("直连")
          : localizeBackendText(input.pathLabel?.trim() ?? "") || t("路径待确认");
  const warnings: string[] = [];
  if (input.digestVerified === false) {
    warnings.push(t("摘要未确认"));
  }
  if (input.degraded) {
    warnings.push(t("网络降级"));
  }
  if (input.retryCount > 0) {
    warnings.push(t("已重试 {n} 次", { n: input.retryCount }));
  }
  return { kind, label, warnings };
}
