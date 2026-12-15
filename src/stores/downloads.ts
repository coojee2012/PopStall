import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import type { DownloadRecord } from "../types/ipc";
import * as api from "../lib/api";

type DownloadsState = {
  items: DownloadRecord[];
  ready: boolean;
  listening: boolean;
  refresh: () => Promise<void>;
  startListening: () => Promise<void>;
  pause: (id: string) => Promise<void>;
  resume: (id: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  remove: (id: string, deleteFile?: boolean) => Promise<void>;
  clearFinished: () => Promise<void>;
  openFile: (path: string) => Promise<void>;
  revealFile: (path: string) => Promise<void>;
};

type DownloadEvent = DownloadRecord & { removed?: boolean };

function upsert(items: DownloadRecord[], rec: DownloadEvent): DownloadRecord[] {
  if (rec.removed) {
    return items.filter((it) => it.id !== rec.id);
  }
  const idx = items.findIndex((it) => it.id === rec.id);
  if (idx < 0) return [rec, ...items].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  const next = items.slice();
  next[idx] = { ...next[idx], ...rec };
  next.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return next;
}

export const useDownloadsStore = create<DownloadsState>((set, get) => ({
  items: [],
  ready: false,
  listening: false,
  async refresh() {
    if (!isTauri()) { set({ items: [], ready: true }); return; }
    try {
      const items = await api.downloadsList();
      set({ items: [...items].sort((a, b) => b.updatedAtMs - a.updatedAtMs), ready: true });
    } catch {
      set({ ready: true });
    }
  },
  async startListening() {
    if (!isTauri()) { set({ items: [], ready: true }); return; }
    if (!get().listening) {
      set({ listening: true });
      const handler = (record: DownloadEvent) => {
        set((state) => ({ items: upsert(state.items, record), ready: true }));
      };
      try { await api.onDownloadState(handler); } catch {}
      try {
        const { listen } = await import("@tauri-apps/api/event");
        await listen<DownloadEvent>("plugin:popstall-mobile://download-state", (e) => handler(e.payload));
      } catch {}
      // light poll as safety net for android/plugin event naming differences
      window.setInterval(() => { void get().refresh(); }, 1500);
    }
    await get().refresh();
  },
  async pause(id) { await api.downloadPause(id); await get().refresh(); },
  async resume(id) { await api.downloadResume(id); await get().refresh(); },
  async cancel(id) { await api.downloadCancel(id); await get().refresh(); },
  async remove(id, deleteFile = false) { await api.downloadRemove(id, deleteFile); set((s) => ({ items: s.items.filter((it) => it.id !== id) })); },
  async clearFinished() { await api.downloadClearFinished(); await get().refresh(); },
  async openFile(path) { await api.downloadOpenFile(path); },
  async revealFile(path) { await api.downloadRevealFile(path); },
}));
