import React, { type ReactNode } from "react";

export const NOVEL_PAGE_CHARS = 1400;

export function decodeTextBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    for (const label of ["gb18030", "gbk", "big5"]) {
      try {
        return new TextDecoder(label).decode(bytes);
      } catch {
        continue;
      }
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

export function breakNovelPages(text: string): string[] {
  const pages: string[] = [];
  let cursor = 0;
  const total = text.length;
  while (cursor < total) {
    let end = Math.min(cursor + NOVEL_PAGE_CHARS, total);
    if (end < total) {
      const windowText = text.slice(cursor, Math.min(end + 120, total));
      const breakAt = Math.max(
        windowText.lastIndexOf("\n\n"),
        windowText.lastIndexOf("。"),
        windowText.lastIndexOf("！"),
        windowText.lastIndexOf("？"),
        windowText.lastIndexOf("\n"),
      );
      if (breakAt > NOVEL_PAGE_CHARS * 0.55) {
        end = cursor + breakAt + 1;
      }
    }
    pages.push(text.slice(cursor, end));
    cursor = end;
  }
  return pages.length ? pages : [""];
}

export function isPagedNovel(path: string, text: string): boolean {
  const base = path.toLowerCase().split(/[?#]/)[0] || "";
  return base.endsWith(".txt") || text.length > NOVEL_PAGE_CHARS * 2;
}

function inline(value: string): ReactNode {
  const nodes: ReactNode[] = [];
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g;
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      nodes.push(value.slice(cursor, index));
    }
    const code = match[1];
    const strong = match[2];
    const linkText = match[3];
    const href = match[4];
    if (code !== undefined) {
      nodes.push(React.createElement("code", { key: `code-${index}` }, code));
    } else if (strong !== undefined) {
      nodes.push(React.createElement("strong", { key: `strong-${index}` }, inline(strong)));
    } else if (linkText !== undefined && href !== undefined) {
      nodes.push(React.createElement("a", { href, key: `link-${index}` }, inline(linkText)));
    }
    cursor = index + match[0].length;
  }
  if (cursor < value.length) {
    nodes.push(value.slice(cursor));
  }
  const only = nodes[0];
  if (nodes.length === 1 && typeof only === "string") {
    return only;
  }
  return nodes;
}

export function markdownToNodes(raw: string): ReactNode[] {
  const lines = String(raw).replace(/\r\n/g, "\n").split("\n");
  const nodes: ReactNode[] = [];
  let paragraph: string[] = [];
  let listItems: ReactNode[] | null = null;
  let codeLines: string[] | null = null;

  const appendBlock = (node: ReactNode): void => {
    (listItems ?? nodes).push(node);
  };

  const flushParagraph = (): void => {
    const text = paragraph.join(" ").trim();
    paragraph = [];
    if (!text) {
      return;
    }
    appendBlock(React.createElement("p", { key: `p-${nodes.length}` }, inline(text)));
  };

  const closeList = (): void => {
    if (listItems === null) {
      return;
    }
    const items = listItems;
    listItems = null;
    nodes.push(React.createElement("ul", { key: `ul-${nodes.length}` }, items));
  };

  const flushCode = (): void => {
    if (codeLines === null) {
      return;
    }
    const code = codeLines.join("\n");
    codeLines = null;
    appendBlock(
      React.createElement(
        "pre",
        { key: `pre-${nodes.length}` },
        React.createElement("code", null, code),
      ),
    );
  };

  for (const line of lines) {
    if (line.startsWith("```")) {
      if (codeLines !== null) {
        flushCode();
      } else {
        flushParagraph();
        codeLines = [];
      }
      continue;
    }
    if (codeLines !== null) {
      codeLines.push(line);
      continue;
    }
    if (/^[-*] /.test(line)) {
      flushParagraph();
      if (listItems === null) {
        listItems = [];
      }
      listItems.push(React.createElement("li", { key: `li-${listItems.length}` }, inline(line.slice(2))));
      continue;
    }
    closeList();
    if (line.startsWith("### ")) {
      flushParagraph();
      nodes.push(React.createElement("h3", { key: `h3-${nodes.length}` }, inline(line.slice(4))));
      continue;
    }
    if (line.startsWith("## ")) {
      flushParagraph();
      nodes.push(React.createElement("h2", { key: `h2-${nodes.length}` }, inline(line.slice(3))));
      continue;
    }
    if (line.startsWith("# ")) {
      flushParagraph();
      nodes.push(React.createElement("h2", { key: `h2-${nodes.length}` }, inline(line.slice(2))));
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    paragraph.push(line);
  }
  if (codeLines !== null) {
    flushCode();
  } else {
    flushParagraph();
  }
  closeList();
  return nodes;
}
