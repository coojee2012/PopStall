import { describe, expect, it } from "vitest";

import { isAbortError, isAndroidWebView, mediaMimeFromPath } from "./playback";

describe("playback helpers", () => {
  it("detects Android WebView user agents", () => {
    expect(
      isAndroidWebView(
        "Mozilla/5.0 (Linux; Android 12; M2004J7AC) AppleWebKit/537.36 Chrome/99.0.4844.88 Mobile Safari/537.36",
      ),
    ).toBe(true);
    expect(isAndroidWebView("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15")).toBe(
      false,
    );
  });

  it("maps common media extensions", () => {
    expect(mediaMimeFromPath("/media/a.mp3")).toBe("audio/mpeg");
    expect(mediaMimeFromPath("/media/clip.MP4?x=1")).toBe("video/mp4");
    expect(mediaMimeFromPath("/media/unknown.bin", "application/octet-stream")).toBe(
      "application/octet-stream",
    );
  });

  it("detects abort errors from play() races", () => {
    expect(isAbortError(new DOMException("The operation was aborted.", "AbortError"))).toBe(true);
    expect(isAbortError(new Error("network"))).toBe(false);
  });
});
