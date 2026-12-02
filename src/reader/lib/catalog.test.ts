import { describe, expect, it } from "vitest";

import {
  CAPS,
  HINTS,
  UNIT,
  displayName,
  filterAndCap,
  formatSize,
  itemLabel,
  shortLabels,
  thumbPath,
  validateCatalog,
  withShortLabels,
  type CatalogItem,
} from "./catalog";

function item(title: string, path = "/media/a.txt", size = 1): CatalogItem {
  return { title, path, size };
}

describe("catalog constants", () => {
  it("ports caps, units, and hints", () => {
    expect(CAPS).toEqual({ image: 360, music: 400, video: 200, novel: 400, document: 200 });
    expect(UNIT).toEqual({ image: "张", music: "首", video: "个", novel: "篇", document: "份" });
    expect(HINTS).toEqual({
      image: "网格是缩略图；点开看原图，可缩放拖拽，也可下载。",
      music: "点一首听；下载会弹出系统保存位置。",
      video: "点一集再播；下载会弹出系统保存位置。",
      novel: "从左边选章节。字号和纸色会记住。",
      document: "选一份打开；下载会弹出系统保存位置。",
    });
  });
});

describe("filterAndCap", () => {
  it("filters case-insensitively and trims the query", () => {
    const items = [item("Alpha"), item("beta"), item("ALPHA 2")];
    expect(filterAndCap(items, "  ALP  ", "novel").map((entry) => entry.title)).toEqual([
      "Alpha",
      "ALPHA 2",
    ]);
  });

  it("caps by theme", () => {
    const items = Array.from({ length: 205 }, (_, index) => item("f" + index));
    expect(filterAndCap(items, "", "video")).toHaveLength(200);
    expect(filterAndCap(items, "", "music")).toHaveLength(205);
  });
});

describe("validateCatalog", () => {
  it("normalizes a valid catalog", () => {
    const result = validateCatalog({
      theme: "novel",
      title: "书摊",
      truncated: 1,
      items: [{ title: "第一章", path: "/media/1.txt", size: "2048" }],
    });
    expect(result).toEqual({
      theme: "novel",
      title: "书摊",
      truncated: true,
      items: [{ title: "第一章", path: "/media/1.txt", size: 2048 }],
    });
  });

  it("coerces invalid sizes to zero", () => {
    const result = validateCatalog({
      theme: "image",
      items: [{ title: "x", path: "/media/x.jpg", size: "oops" }],
    });
    expect(result.items[0]?.size).toBe(0);
    expect(result.title).toBe("");
    expect(result.truncated).toBe(false);
  });

  it("rejects malformed catalogs and unsafe paths", () => {
    expect(() => validateCatalog(null)).toThrow();
    expect(() => validateCatalog({ theme: "novel", items: {} })).toThrow();
    expect(() =>
      validateCatalog({ theme: "novel", items: [{ title: "x", path: "../secret.txt" }] }),
    ).toThrow();
    expect(() =>
      validateCatalog({ theme: "novel", items: [{ title: "x", path: "/media/../secret.txt" }] }),
    ).toThrow();
    expect(() =>
      validateCatalog({ theme: "novel", items: [{ title: "x", path: "https://example.com/a.txt" }] }),
    ).toThrow();
    expect(() => validateCatalog({ theme: "site", items: [] })).toThrow();
  });
});

describe("formatSize", () => {
  it("formats byte thresholds", () => {
    expect(formatSize(0)).toBe("0 B");
    expect(formatSize(1023)).toBe("1023 B");
    expect(formatSize(1024)).toBe("1 KB");
    expect(formatSize(1536)).toBe("2 KB");
    expect(formatSize(1572864)).toBe("1.5 MB");
    expect(formatSize(10485760)).toBe("10 MB");
    expect(formatSize(1073741824)).toBe("1.0 GB");
    expect(formatSize("oops")).toBe("0 B");
  });
});

describe("displayName", () => {
  it("keeps short titles and defaults empty titles", () => {
    expect(displayName("  short.txt  ")).toBe("short.txt");
    expect(displayName("")).toBe("未命名");
  });

  it("ellipsizes the middle while keeping the extension", () => {
    expect(displayName("这是一个非常非常长的标题.txt", 12)).toBe("这是一个非常非…的标题.txt");
  });
});

describe("shortLabels", () => {
  it("drops a shared collection path and trailing file metadata", () => {
    expect(
      shortLabels([
        "wolongsheng150/一、金庸全集（45本）/★2.射雕侠侣（完本）【作者：金庸】",
        "wolongsheng150/一、金庸全集（45本）/★3.神雕侠侣（完本）【作者：金庸】",
      ]),
    ).toEqual(["2.射雕侠侣", "3.神雕侠侣"]);
  });

  it("keeps chapter numbers when the shared prefix ends mid-number", () => {
    expect(
      shortLabels([
        "books/《金庸全集》第001章 风雪惊变",
        "books/《金庸全集》第002章 江南七怪",
      ]),
    ).toEqual(["第001章 风雪惊变", "第002章 江南七怪"]);
  });

  it("strips a decorative prefix but keeps the chapter token", () => {
    expect(shortLabels(["【精校版】射雕英雄传 第001回", "【精校版】射雕英雄传 第002回"])).toEqual([
      "第001回",
      "第002回",
    ]);
  });

  it("keeps the folder when file names collide", () => {
    expect(shortLabels(["卷一/第01章", "卷二/第01章"])).toEqual(["卷一/第01章", "卷二/第01章"]);
  });

  it("handles a single chapter and empty input", () => {
    expect(shortLabels(["series/★1.天龙八部（完本）【作者：金庸】"])).toEqual(["1.天龙八部"]);
    expect(shortLabels([])).toEqual([]);
  });

  it("falls back to the full name when a cut would leave only a number", () => {
    expect(shortLabels(["Chapter 001", "Chapter 002"])).toEqual(["Chapter 001", "Chapter 002"]);
  });

  it("attaches labels without touching the full title", () => {
    const catalog = withShortLabels({
      theme: "novel",
      title: "书摊",
      truncated: false,
      items: [
        {
          title: "wolongsheng150/一、全集（45本）/★2.射雕侠侣（完本）【作者：金庸】",
          path: "/media/2.txt",
          size: 10,
        },
      ],
    });
    expect(catalog.items[0].title).toContain("wolongsheng150");
    expect(catalog.items[0].label).toBe("2.射雕侠侣");
    expect(itemLabel(catalog.items[0], 30)).toBe("2.射雕侠侣");
  });
});

describe("thumbPath", () => {
  it("prefixes media paths only", () => {
    expect(thumbPath("/media/a.jpg")).toBe("/_stall/thumb/media/a.jpg");
    expect(thumbPath("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
  });
});
