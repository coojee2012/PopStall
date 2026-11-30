import React, { type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import {
  NOVEL_PAGE_CHARS,
  breakNovelPages,
  decodeTextBytes,
  isPagedNovel,
  markdownToNodes,
} from "./novel";

function bytes(values: number[]): ArrayBuffer {
  return Uint8Array.from(values).buffer;
}

function withPrefix(prefix: number[], text: string): ArrayBuffer {
  const tail = new TextEncoder().encode(text);
  return Uint8Array.from([...prefix, ...tail]).buffer;
}

describe("decodeTextBytes", () => {
  it("strips a UTF-8 BOM", () => {
    expect(decodeTextBytes(withPrefix([0xef, 0xbb, 0xbf], "你好"))).toBe("你好");
  });

  it("strips UTF-16LE and UTF-16BE BOMs", () => {
    expect(decodeTextBytes(bytes([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]))).toBe("Hi");
    expect(decodeTextBytes(bytes([0xfe, 0xff, 0x00, 0x48, 0x00, 0x69]))).toBe("Hi");
  });

  it("decodes valid UTF-8 without a BOM", () => {
    expect(decodeTextBytes(withPrefix([], "中文正文"))).toBe("中文正文");
  });

  it("decodes UTF-8 when a multibyte character crosses the 8192-byte sample boundary", () => {
    const text = `${"a".repeat(8191)}中`;
    expect(decodeTextBytes(withPrefix([], text))).toBe(text);
  });

  it("falls back to gb18030 for non-UTF-8 bytes", () => {
    expect(decodeTextBytes(bytes([0xd6, 0xd0, 0xce, 0xc4]))).toBe("中文");
  });
});

describe("breakNovelPages", () => {
  it("breaks after punctuation inside the 770..1400 window", () => {
    const text = "a".repeat(900) + "。" + "b".repeat(1000);
    const pages = breakNovelPages(text);
    expect(pages[0]).toHaveLength(901);
    expect(pages[0]?.endsWith("。")).toBe(true);
    expect(pages[1]?.startsWith("b")).toBe(true);
  });

  it("ignores break candidates before 770 characters", () => {
    const text = "a".repeat(500) + "。" + "b".repeat(2000);
    const pages = breakNovelPages(text);
    expect(pages[0]).toHaveLength(NOVEL_PAGE_CHARS);
    expect(pages[0]?.endsWith("b")).toBe(true);
  });

  it("caps a page at 1400 characters when no break exists", () => {
    const pages = breakNovelPages("x".repeat(3000));
    expect(pages.map((page) => page.length)).toEqual([1400, 1400, 200]);
  });

  it("always returns one page", () => {
    expect(breakNovelPages("")).toEqual([""]);
  });
});

describe("isPagedNovel", () => {
  it("pages .txt paths even when short", () => {
    expect(isPagedNovel("/media/a.TXT?x=1", "short")).toBe(true);
    expect(isPagedNovel("/media/a.txt#p2", "short")).toBe(true);
  });

  it("pages long non-txt text only above 2800 characters", () => {
    expect(isPagedNovel("/media/a.md", "x".repeat(2800))).toBe(false);
    expect(isPagedNovel("/media/a.md", "x".repeat(2801))).toBe(true);
  });
});

type Props = { children?: ReactNode; href?: string };

function isProps(value: unknown): value is Props {
  return typeof value === "object" && value !== null;
}

function propsOf(node: ReactNode): Props {
  if (!React.isValidElement(node)) {
    throw new Error("expected React element");
  }
  const props: unknown = node.props;
  if (!isProps(props)) {
    throw new Error("expected element props");
  }
  return props;
}

function typeOf(node: ReactNode): string | null {
  if (!React.isValidElement(node)) {
    return null;
  }
  return typeof node.type === "string" ? node.type : null;
}

function elementTypes(nodes: ReactNode[]): string[] {
  return nodes
    .map(typeOf)
    .filter((type): type is string => type !== null);
}

function childrenOf(node: ReactNode): ReactNode[] {
  const children = propsOf(node).children;
  if (children === undefined) {
    return [];
  }
  return Array.isArray(children) ? children : [children];
}

function findElement(nodes: ReactNode[], type: string): ReactNode {
  const found = nodes.find((node) => typeOf(node) === type);
  if (found === undefined) {
    throw new Error(`expected ${type} element`);
  }
  return found;
}

describe("markdownToNodes", () => {
  it("maps headings to h2 and h3", () => {
    const nodes = markdownToNodes("# One\n## Two\n### Three");
    expect(nodes.map(typeOf)).toEqual(["h2", "h2", "h3"]);
    expect(propsOf(nodes[0]).children).toBe("One");
    expect(propsOf(nodes[1]).children).toBe("Two");
    expect(propsOf(nodes[2]).children).toBe("Three");
  });

  it("groups list items into one ul", () => {
    const nodes = markdownToNodes("- one\n* two");
    expect(nodes.map(typeOf)).toEqual(["ul"]);
    const items = childrenOf(nodes[0]);
    expect(items.map(typeOf)).toEqual(["li", "li"]);
    expect(propsOf(items[0]).children).toBe("one");
    expect(propsOf(items[1]).children).toBe("two");
  });

  it("renders fenced code as pre/code with literal text", () => {
    const nodes = markdownToNodes("```\nconst x = 1;\n```");
    expect(nodes.map(typeOf)).toEqual(["pre"]);
    const code = childrenOf(nodes[0]);
    expect(code.map(typeOf)).toEqual(["code"]);
    expect(propsOf(code[0]).children).toBe("const x = 1;");
  });

  it("flushes paragraphs on blank lines", () => {
    const nodes = markdownToNodes("first line\nsecond line\n\nthird");
    expect(nodes.map(typeOf)).toEqual(["p", "p"]);
    expect(propsOf(nodes[0]).children).toBe("first line second line");
    expect(propsOf(nodes[1]).children).toBe("third");
  });

  it("parses inline code, strong, and root-relative links", () => {
    const nodes = markdownToNodes("Use `code` and **bold** and [go](/path).");
    expect(nodes.map(typeOf)).toEqual(["p"]);
    const children = childrenOf(nodes[0]);
    expect(elementTypes(children)).toEqual(["code", "strong", "a"]);
    expect(propsOf(findElement(children, "code")).children).toBe("code");
    expect(propsOf(findElement(children, "strong")).children).toBe("bold");
    expect(propsOf(findElement(children, "a")).href).toBe("/path");
  });

  it("keeps non-root links and markup text inert", () => {
    const nodes = markdownToNodes(
      "[bad](javascript:alert(1)) <img src=x onerror=alert(1)> [<b>x</b>](/safe)",
    );
    expect(nodes.map(typeOf)).toEqual(["p"]);
    expect("dangerouslySetInnerHTML" in propsOf(nodes[0])).toBe(false);

    const children = childrenOf(nodes[0]);
    expect(elementTypes(children)).toEqual(["a"]);
    const link = findElement(children, "a");
    expect(propsOf(link).href).toBe("/safe");
    expect(propsOf(link).children).toBe("<b>x</b>");
    expect(
      children.some(
        (child) => typeof child === "string" && child.includes("<img src=x onerror=alert(1)>"),
      ),
    ).toBe(true);
  });
});
