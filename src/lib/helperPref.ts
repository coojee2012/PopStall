import * as api from "./api";
import { errorMessage } from "./utils";

const PREF_KEY = "popstall.helper.v1";
export const DEFAULT_LIMIT_BPS = 1024 * 1024;

export type HelperPref = {
  enabled: boolean;
  limitBps: number;
  listenPort: string;
};

export function loadHelperPref(): HelperPref {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) {
      return { enabled: false, limitBps: DEFAULT_LIMIT_BPS, listenPort: "" };
    }
    const parsed = JSON.parse(raw) as Partial<HelperPref>;
    return {
      enabled: Boolean(parsed.enabled),
      limitBps: typeof parsed.limitBps === "number" ? parsed.limitBps : DEFAULT_LIMIT_BPS,
      listenPort: typeof parsed.listenPort === "string" ? parsed.listenPort : "",
    };
  } catch {
    return { enabled: false, limitBps: DEFAULT_LIMIT_BPS, listenPort: "" };
  }
}

export function saveHelperPref(pref: HelperPref) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(pref));
  } catch {
    // Preference still applies for this session.
  }
}

export function parseHelperListenPort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error("端口请填 1–65535 的整数，或留空用随机端口");
  }
  return value;
}

/** Apply saved「我来当中继」even when the stall page is not mounted. */
export async function restoreHelperFromPref(): Promise<void> {
  const platform = await api.getAppPlatform().catch(() => "browser" as const);
  if (platform === "browser") {
    return;
  }
  const pref = loadHelperPref();
  let port: number | null = null;
  try {
    port = parseHelperListenPort(pref.listenPort);
  } catch {
    port = null;
  }
  try {
    const status = await api.helperSet(pref.enabled, pref.limitBps, port);
    saveHelperPref({
      enabled: status.enabled,
      limitBps: status.limitBps,
      listenPort: status.listenPort ? String(status.listenPort) : pref.listenPort,
    });
  } catch (error) {
    console.warn("restore helper pref failed", errorMessage(error));
  }
}
