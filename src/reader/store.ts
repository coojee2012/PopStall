import { create } from "zustand";

import { t } from "./i18n";
import type { Catalog, CatalogItem, ThemeId } from "./lib/catalog";
import { filterAndCap, validateCatalog, withShortLabels } from "./lib/catalog";
import { buildSaveAsUrl } from "./lib/download";
import { breakNovelPages, decodeTextBytes, isPagedNovel, markdownToNodes } from "./lib/novel";
import {
  type PaperMode as Paper,
  pageKey,
  readFontSize,
  readPage,
  readPaper,
  readRememberedChapter,
  writeFontSize,
  writePage,
  writePaper,
  writeRememberedChapter,
} from "./lib/persist";

const THEMES: readonly ThemeId[] = ["image", "music", "video", "novel", "document"];
const PAPER_ORDER: readonly Paper[] = ["day", "green", "night"];

let openToken = 0;

function themeFromDataset(value: string | undefined): ThemeId {
  return THEMES.find((theme) => theme === value) ?? "image";
}

function catalogFailure(): Pick<ReaderState, "catalogStatus" | "catalogError" | "shown"> {
  return {
    catalogStatus: "error",
    catalogError: t("目录没有打开。"),
    shown: [],
  };
}

export type LightboxState = {
  item: CatalogItem;
  index: number;
};

export type ReaderState = {
  theme: ThemeId;
  stallTitle: string;
  catalog: Catalog | null;
  catalogStatus: "loading" | "ready" | "error";
  catalogError: string | null;
  query: string;
  shown: CatalogItem[];
  openItem: CatalogItem | null;
  readStatus: "idle" | "loading" | "ready" | "error";
  readError: string | null;
  text: string;
  nodes: ReturnType<typeof markdownToNodes>;
  pages: string[];
  pageIndex: number;
  fontSize: number;
  paper: Paper;
  tocOpen: boolean;
  settingsOpen: boolean;
  downloadBusy: Record<string, boolean>;
  downloadNotice: string | null;
  lightbox: LightboxState | null;
  mediaUrl: string | null;
  bootstrap: () => Promise<void>;
  setQuery: (query: string) => void;
  openChapter: (item: CatalogItem) => Promise<void>;
  turnPage: (delta: number) => void;
  resizeFont: (delta: number) => void;
  setPaper: (paper: Paper) => void;
  togglePaper: () => void;
  setTocOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  download: (item: CatalogItem) => void;
  clearDownloadNotice: () => void;
  setLightbox: (lightbox: LightboxState | null) => void;
  setMediaUrl: (url: string | null) => void;
};

export const useReader = create<ReaderState>((set, get) => ({
  theme: "image",
  stallTitle: "",
  catalog: null,
  catalogStatus: "loading",
  catalogError: null,
  query: "",
  shown: [],
  openItem: null,
  readStatus: "idle",
  readError: null,
  text: "",
  nodes: markdownToNodes(""),
  pages: [],
  pageIndex: 0,
  fontSize: readFontSize(),
  paper: readPaper(),
  tocOpen: false,
  settingsOpen: false,
  downloadBusy: {},
  downloadNotice: null,
  lightbox: null,
  mediaUrl: null,

  async bootstrap() {
    const theme = themeFromDataset(document.body.dataset.theme);
    const stallTitle = document.body.dataset.stallTitle ?? "";
    set({
      theme,
      stallTitle,
      catalog: null,
      catalogStatus: "loading",
      catalogError: null,
      query: "",
      shown: [],
      openItem: null,
      readStatus: "idle",
      readError: null,
      text: "",
      nodes: markdownToNodes(""),
      pages: [],
      pageIndex: 0,
      lightbox: null,
      mediaUrl: null,
    });

    try {
      const response = await fetch("/_stall/catalog.json");
      if (!response.ok) {
        set(catalogFailure());
        return;
      }
      const payload: unknown = await response.json();
      const catalog = withShortLabels(validateCatalog(payload));
      const shown = filterAndCap(catalog.items, "", theme);
      set({ catalog, shown, catalogStatus: "ready", catalogError: null });
      if (shown.length === 0) {
        set({ catalogError: t("这个主题里还没有可以展示的文件。") });
        return;
      }
      if (theme === "novel") {
        const remembered = readRememberedChapter(stallTitle);
        const target = shown.find((item) => item.path === remembered) ?? shown[0];
        if (target) {
          await get().openChapter(target);
        }
      }
    } catch (error) {
      if (error instanceof Error || typeof error === "string") {
        set(catalogFailure());
        return;
      }
      set(catalogFailure());
    }
  },

  setQuery(query) {
    const { catalog, theme, openItem } = get();
    const shown = catalog ? filterAndCap(catalog.items, query, theme) : [];
    set({ query, shown });
    if (openItem && shown.some((item) => item.path === openItem.path)) {
      return;
    }
    const next = shown[0];
    if (!next) {
      set({
        openItem: null,
        readStatus: "idle",
        readError: null,
        text: "",
        nodes: markdownToNodes(""),
        pages: [],
        pageIndex: 0,
        lightbox: null,
        mediaUrl: null,
      });
      return;
    }
    if (theme === "novel") {
      void get().openChapter(next);
      return;
    }
    set({
      openItem: next,
      readStatus: "idle",
      readError: null,
      text: "",
      nodes: markdownToNodes(""),
      pages: [],
      pageIndex: 0,
      lightbox: null,
      mediaUrl: null,
    });
  },

  async openChapter(item) {
    const token = ++openToken;
    const { stallTitle } = get();
    writeRememberedChapter(stallTitle, item.path);
    set({
      openItem: item,
      readStatus: "loading",
      readError: null,
      text: t("正在翻开…"),
      nodes: markdownToNodes(""),
      pages: [],
      pageIndex: 0,
    });

    try {
      const response = await fetch(item.path);
      if (token !== openToken) {
        return;
      }
      if (!response.ok) {
        const message = t("这一章打不开（{status}）。换一章或返回重进摊位。", { status: response.status });
        set({
          readStatus: "error",
          readError: message,
          text: message,
          nodes: markdownToNodes(""),
          pages: [],
          pageIndex: 0,
        });
        return;
      }
      const buffer = await response.arrayBuffer();
      if (token !== openToken) {
        return;
      }
      if (buffer.byteLength === 0) {
        const message = t("这一章是空的。");
        set({
          readStatus: "error",
          readError: message,
          text: message,
          nodes: markdownToNodes(""),
          pages: [],
          pageIndex: 0,
        });
        return;
      }
      const decoded = decodeTextBytes(buffer).replace(/^\uFEFF/, "");
      if (!decoded.trim()) {
        const message = t("解出来没有可读文字。若是扫描版，请改用文档主题看 PDF。");
        set({
          readStatus: "error",
          readError: message,
          text: message,
          nodes: markdownToNodes(""),
          pages: [],
          pageIndex: 0,
        });
        return;
      }
      if (isPagedNovel(item.path, decoded)) {
        const pages = breakNovelPages(decoded);
        const key = pageKey(stallTitle, item.path);
        const saved = readPage(key);
        const pageIndex = Math.min(Math.max(0, Math.trunc(saved)), pages.length - 1);
        writePage(key, pageIndex);
        set({
          readStatus: "ready",
          readError: null,
          text: pages[pageIndex] ?? "",
          nodes: markdownToNodes(""),
          pages,
          pageIndex,
        });
        return;
      }
      set({
        readStatus: "ready",
        readError: null,
        text: decoded,
        nodes: markdownToNodes(decoded),
        pages: [],
        pageIndex: 0,
      });
    } catch (error) {
      if (token !== openToken) {
        return;
      }
      const detail = error instanceof Error ? error.message : String(error);
      const message = t("这一章加载失败：{error}", { error: detail });
      set({
        readStatus: "error",
        readError: message,
        text: message,
        nodes: markdownToNodes(""),
        pages: [],
        pageIndex: 0,
      });
    }
  },

  turnPage(delta) {
    const { pages, pageIndex, stallTitle, openItem } = get();
    if (pages.length === 0) {
      return;
    }
    const next = Math.min(Math.max(0, pageIndex + delta), pages.length - 1);
    if (next === pageIndex) {
      return;
    }
    set({ pageIndex: next, text: pages[next] ?? "" });
    if (openItem) {
      writePage(pageKey(stallTitle, openItem.path), next);
    }
  },

  resizeFont(delta) {
    const next = Math.min(28, Math.max(16, get().fontSize + delta));
    writeFontSize(next);
    set({ fontSize: next });
  },

  setPaper(paper) {
    writePaper(paper);
    set({ paper });
  },

  togglePaper() {
    const current = get().paper;
    const index = PAPER_ORDER.indexOf(current);
    const next = PAPER_ORDER[(index + 1) % PAPER_ORDER.length] ?? "day";
    get().setPaper(next);
  },

  setTocOpen(open) {
    set({ tocOpen: open });
  },

  setSettingsOpen(open) {
    set({ settingsOpen: open });
  },

  download(item) {
    set((state) => ({
      downloadBusy: { ...state.downloadBusy, [item.path]: true },
      downloadNotice: t("已开始下载，可在闪摊主窗口的“下载”里查看进度。"),
    }));
    try {
      window.location.assign(buildSaveAsUrl(item));
    } finally {
      window.setTimeout(() => {
        set((state) => ({ downloadBusy: { ...state.downloadBusy, [item.path]: false } }));
      }, 1200);
      window.setTimeout(() => {
        set((state) => (state.downloadNotice ? { downloadNotice: null } : state));
      }, 3500);
    }
  },

  clearDownloadNotice() {
    set({ downloadNotice: null });
  },

  setLightbox(lightbox) {
    set({ lightbox });
  },

  setMediaUrl(url) {
    set({ mediaUrl: url });
  },
}));
