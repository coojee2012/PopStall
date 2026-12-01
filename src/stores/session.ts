import { create } from "zustand";

import * as api from "../lib/api";
import { rememberVisit } from "../lib/memory";
import { errorMessage } from "../lib/utils";
import type { HostInfo, ScanReport, StageInfo, StallChoice, ThemeId } from "../types/ipc";
import { solicitHelperUpgrade } from "./route";

const themeOrder: ThemeId[] = ["image", "music", "video", "novel", "document"];

function preferredChoice(scan: ScanReport): StallChoice | null {
  const theme = themeOrder.find((item) => scan.counts[item] > 0);
  if (theme) {
    return theme;
  }
  return scan.hasIndex ? "site" : null;
}

type SessionState = {
  folder: string | null;
  folderLabel: string | null;
  folderSnapshot: boolean;
  scan: ScanReport | null;
  scanning: boolean;
  choice: StallChoice | null;
  port: string;
  blurb: string;
  password: string;
  host: HostInfo | null;
  openedAt: number | null;
  stage: StageInfo | null;
  lastSeenId: string | null;
  hostBusy: boolean;
  guestBusy: boolean;
  error: string | null;
  chooseFolder: () => Promise<void>;
  setChoice: (choice: StallChoice) => void;
  setPort: (port: string) => void;
  setBlurb: (blurb: string) => void;
  setPassword: (password: string) => void;
  startHost: () => Promise<void>;
  stopHost: () => Promise<void>;
  openPreview: () => Promise<void>;
  openGuest: (shareCode: string, password?: string) => Promise<boolean>;
  openDiscovered: (
    endpointId: string,
    title: string,
    detail?: { label?: string; blurb?: string; password?: string },
  ) => Promise<boolean>;
  refreshHost: () => Promise<void>;
  closeStage: () => Promise<void>;
};

export const useSession = create<SessionState>((set, get) => ({
  folder: null,
  folderLabel: null,
  folderSnapshot: false,
  scan: null,
  scanning: false,
  choice: null,
  port: "3000",
  blurb: "",
  password: "",
  host: null,
  openedAt: null,
  stage: null,
  lastSeenId: null,
  hostBusy: false,
  guestBusy: false,
  error: null,

  async chooseFolder() {
    set({ error: null });
    try {
      const picked = await api.pickFolder();
      if (!picked) {
        return;
      }
      set({ folder: picked.path, folderLabel: picked.label, folderSnapshot: picked.snapshot, scanning: true, scan: null, choice: null });
      const scan = await api.scanFolder(picked.path, picked.label);
      set({ scan, scanning: false, choice: preferredChoice(scan) });
    } catch (error) {
      set({ error: errorMessage(error), scanning: false });
    }
  },

  setChoice(choice) {
    set({ choice, error: null });
  },

  setPort(port) {
    set({ port });
  },

  setBlurb(blurb) {
    set({ blurb: Array.from(blurb).slice(0, 100).join("") });
  },

  setPassword(password) {
    set({ password: Array.from(password).slice(0, 48).join("") });
  },

  async startHost() {
    const { folder, folderLabel, choice, port, blurb, password } = get();
    if (!choice) {
      set({ error: "先选一种开张方式" });
      return;
    }
    if (choice === "app") {
      const parsed = Number(port);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        set({ error: "端口要是 1 到 65535 之间的整数" });
        return;
      }
      set({ hostBusy: true, error: null });
      try {
        const host = await api.startHost({ mode: "app", port: parsed, blurb, password });
        set({ host, openedAt: Date.now() });
      } catch (error) {
        set({ error: errorMessage(error) });
      } finally {
        set({ hostBusy: false });
      }
      return;
    }
    if (!folder) {
      set({ error: "先选择一个本地文件夹" });
      return;
    }
    set({ hostBusy: true, error: null });
    try {
      const host = await api.startHost({ mode: choice, root: folder, label: folderLabel ?? undefined, blurb, password });
      set({ host, openedAt: Date.now() });
    } catch (error) {
      set({ error: errorMessage(error) });
    } finally {
      set({ hostBusy: false });
    }
  },

  async stopHost() {
    set({ hostBusy: true, error: null });
    try {
      if (get().stage?.kind === "preview") {
        await api.closeStage();
        set({ stage: null });
      }
      await api.stopHost();
      set({ host: null, openedAt: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    } finally {
      set({ hostBusy: false });
    }
  },

  async openPreview() {
    const host = get().host;
    if (!host) {
      set({ error: "先把摊位开起来" });
      return;
    }
    set({ guestBusy: true, error: null });
    try {
      const stage = await api.openPreview(host.localUrl, host.modeLabel);
      set({ stage });
    } catch (error) {
      set({ error: errorMessage(error) });
    } finally {
      set({ guestBusy: false });
    }
  },

  async openGuest(shareCode: string, password?: string) {
    const trimmed = shareCode.trim();
    if (!trimmed) {
      set({ error: "先粘贴对方的分享码" });
      return false;
    }
    set({ guestBusy: true, error: null });
    try {
      const stage = await api.openGuest(trimmed, password);
      if (stage.endpointId) {
        rememberVisit({ endpointId: stage.endpointId, title: stage.title || "对方的摊位" });
      }
      set({ stage, lastSeenId: stage.endpointId ?? null });
      solicitHelperUpgrade(stage.endpointId ?? undefined);
      return true;
    } catch (error) {
      set({ error: errorMessage(error) });
      return false;
    } finally {
      set({ guestBusy: false });
    }
  },

  async openDiscovered(endpointId: string, title: string, detail?: { label?: string; blurb?: string; password?: string }) {
    set({ guestBusy: true, error: null });
    try {
      const stage = await api.openDiscovered(endpointId, title, detail?.password);
      rememberVisit({ endpointId, title, label: detail?.label, blurb: detail?.blurb });
      set({ stage, lastSeenId: endpointId });
      solicitHelperUpgrade(endpointId);
      return true;
    } catch (error) {
      set({ error: errorMessage(error) });
      return false;
    } finally {
      set({ guestBusy: false });
    }
  },

  async refreshHost() {
    const current = get().host;
    if (!current) {
      return;
    }
    try {
      const host = await api.hostStatus();
      if (!host) {
        return;
      }
      if (host.shareCode !== current.shareCode || host.relayReady !== current.relayReady) {
        set({ host });
      }
    } catch {
      // Keep the share code already on screen.
    }
  },

  async closeStage() {
    set({ guestBusy: true, error: null });
    try {
      await api.closeStage();
      set({ stage: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    } finally {
      set({ guestBusy: false });
    }
  },
}));

/**
 * Android StageActivity lives above MainActivity. System back finishes the activity
 * without clearing React `stage`, leaving the empty Stage chrome. When MainActivity
 * resumes, consume the native pending dismiss and tear down like「返回广场」.
 */
export function startAndroidStageBridge(): () => void {
  let alive = true;
  let armed = false;
  let checking = false;
  let unlistenResume: (() => void) | undefined;
  const retryTimers = new Set<ReturnType<typeof setTimeout>>();

  const clearRetries = () => {
    for (const timer of retryTimers) {
      clearTimeout(timer);
    }
    retryTimers.clear();
  };

  const sync = () => {
    if (!alive || !armed || checking) {
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    if (!useSession.getState().stage) {
      return;
    }
    checking = true;
    void (async () => {
      try {
        const label = await api.takeAndroidStageDismiss();
        if (!alive || !label) {
          return;
        }
        if (useSession.getState().stage) {
          await useSession.getState().closeStage();
        }
      } catch {
        // Desktop builds / missing plugin — ignore.
      } finally {
        checking = false;
      }
    })();
  };

  /** Resume can beat StageActivity.onDestroy; retry a few times after focus returns. */
  const syncSoon = () => {
    sync();
    for (const ms of [40, 120, 320]) {
      const timer = setTimeout(() => {
        retryTimers.delete(timer);
        sync();
      }, ms);
      retryTimers.add(timer);
    }
  };

  void (async () => {
    if ((await api.getAppPlatform()) !== "android" || !alive) {
      return;
    }
    armed = true;
    document.addEventListener("visibilitychange", syncSoon);
    window.addEventListener("focus", syncSoon);
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      unlistenResume = await getCurrentWindow().listen("tauri://resumed", () => {
        syncSoon();
      });
    } catch {
      // Window plugin unavailable — visibility/focus still cover most OEMs.
    }
    syncSoon();
  })();

  return () => {
    alive = false;
    clearRetries();
    if (armed) {
      document.removeEventListener("visibilitychange", syncSoon);
      window.removeEventListener("focus", syncSoon);
    }
    unlistenResume?.();
  };
}
