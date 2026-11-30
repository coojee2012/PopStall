import { describe, expect, it } from "vitest";

import { buildSaveAsUrl, fileNameForSave, isTypingTarget } from "./download";

function keyboardEvent(target: unknown): KeyboardEvent {
  return { target } as KeyboardEvent;
}

describe("fileNameForSave", () => {
  it("sanitizes titles that already have an extension", () => {
    expect(fileNameForSave("a:b/c?.txt", "/media/other.txt")).toBe("a_b_c_.txt");
  });

  it("borrows the extension from the path", () => {
    expect(fileNameForSave("Chapter", "/media/notes.pdf")).toBe("Chapter.pdf");
  });

  it("falls back to download", () => {
    expect(fileNameForSave("", "/media/")).toBe("download");
  });
});

describe("buildSaveAsUrl", () => {
  it("encodes path and save name exactly", () => {
    expect(buildSaveAsUrl({ title: "x y&z.txt", path: "/media/a b&c.txt" })).toBe(
      "/_stall/save-as?path=%2Fmedia%2Fa%20b%26c.txt&name=x%20y%26z.txt",
    );
  });
});

describe("isTypingTarget", () => {
  it("guards inputs, textareas, and editable content", () => {
    expect(isTypingTarget(keyboardEvent({ tagName: "INPUT" }))).toBe(true);
    expect(isTypingTarget(keyboardEvent({ tagName: "TEXTAREA" }))).toBe(true);
    expect(isTypingTarget(keyboardEvent({ tagName: "DIV", isContentEditable: true }))).toBe(true);
    expect(isTypingTarget(keyboardEvent({ tagName: "DIV", isContentEditable: false }))).toBe(false);
    expect(isTypingTarget(keyboardEvent({ tagName: "BUTTON" }))).toBe(false);
    expect(isTypingTarget(keyboardEvent(null))).toBe(false);
    expect(isTypingTarget(keyboardEvent({ isContentEditable: true }))).toBe(false);
  });
});
