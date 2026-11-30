import { beforeEach, describe, expect, it } from "vitest";

import {
  chapterKey,
  pageKey,
  readFontSize,
  readPage,
  readPaper,
  readRememberedChapter,
  writeFontSize,
  writePage,
  writePaper,
  writeRememberedChapter,
} from "./persist";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
    clear(): void {
      data.clear();
    },
    key(index: number): string | null {
      return [...data.keys()][index] ?? null;
    },
    get length(): number {
      return data.size;
    },
  };
}

function installStorage(storage: unknown): void {
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  installStorage(memoryStorage());
});

describe("persist keys", () => {
  it("uses exact storage keys", () => {
    expect(chapterKey("夜市")).toBe("popstall-chapter:夜市");
    expect(pageKey("夜市", "/media/a.txt")).toBe("popstall-page:夜市:/media/a.txt");

    writeFontSize(20);
    writePaper("green");
    writeRememberedChapter("夜市", "/media/a.txt");
    writePage(pageKey("夜市", "/media/a.txt"), 3);

    const storage = globalThis.localStorage;
    expect(storage.getItem("popstall-read-size")).toBe("20");
    expect(storage.getItem("popstall-paper")).toBe("green");
    expect(storage.getItem("popstall-chapter:夜市")).toBe("/media/a.txt");
    expect(storage.getItem("popstall-page:夜市:/media/a.txt")).toBe("3");
  });
});

describe("readFontSize", () => {
  it("defaults to 18 and clamps to 16..28", () => {
    expect(readFontSize()).toBe(18);
    globalThis.localStorage.setItem("popstall-read-size", "10");
    expect(readFontSize()).toBe(16);
    globalThis.localStorage.setItem("popstall-read-size", "16");
    expect(readFontSize()).toBe(16);
    globalThis.localStorage.setItem("popstall-read-size", "28");
    expect(readFontSize()).toBe(28);
    globalThis.localStorage.setItem("popstall-read-size", "99");
    expect(readFontSize()).toBe(28);
    globalThis.localStorage.setItem("popstall-read-size", "oops");
    expect(readFontSize()).toBe(18);
  });
});

describe("readPaper", () => {
  it("maps legacy night and green, defaults to day", () => {
    expect(readPaper()).toBe("day");
    globalThis.localStorage.setItem("popstall-paper", "night");
    expect(readPaper()).toBe("night");
    globalThis.localStorage.setItem("popstall-paper", "green");
    expect(readPaper()).toBe("green");
    globalThis.localStorage.setItem("popstall-paper", "sepia");
    expect(readPaper()).toBe("day");
  });
});

describe("chapter and page reads", () => {
  it("returns remembered values and numeric pages", () => {
    expect(readRememberedChapter("夜市")).toBeNull();
    writeRememberedChapter("夜市", "/media/b.txt");
    expect(readRememberedChapter("夜市")).toBe("/media/b.txt");

    const key = pageKey("夜市", "/media/b.txt");
    expect(readPage(key)).toBe(0);
    writePage(key, 7);
    expect(readPage(key)).toBe(7);
    globalThis.localStorage.setItem(key, "bad");
    expect(readPage(key)).toBe(0);
  });
});

describe("storage failures", () => {
  it("never throws", () => {
    installStorage({
      getItem(): string | null {
        throw new Error("blocked");
      },
      setItem(): void {
        throw new Error("blocked");
      },
    });

    expect(readFontSize()).toBe(18);
    expect(readPaper()).toBe("day");
    expect(readRememberedChapter("x")).toBeNull();
    expect(readPage("k")).toBe(0);
    expect(() => writeFontSize(20)).not.toThrow();
    expect(() => writePaper("night")).not.toThrow();
    expect(() => writeRememberedChapter("x", "/media/a")).not.toThrow();
    expect(() => writePage("k", 1)).not.toThrow();
  });
});
