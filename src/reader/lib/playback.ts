/** Android WebView MediaPlayer cannot decode blob: media URLs. */
export function isAndroidWebView(ua = navigator.userAgent): boolean {
  return /Android/i.test(ua);
}

export function mediaMimeFromPath(path: string, fallback = "application/octet-stream"): string {
  const ext = path.split(/[?#]/)[0]?.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    flac: "audio/flac",
    ogg: "audio/ogg",
    opus: "audio/ogg",
    m4a: "audio/mp4",
    aac: "audio/mp4",
    mp4: "video/mp4",
    m4v: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    mkv: "video/x-matroska",
    ogv: "video/ogg",
  };
  return map[ext] ?? fallback;
}

/** Drain the guest MediaHub cache so a later HTTP play can read from disk. */
export async function warmMediaCache(
  path: string,
): Promise<{ mime: string; buffer: ArrayBuffer }> {
  const response = await fetch(path);
  if (!response.ok) {
    const detail = (await response.text()).trim().slice(0, 160);
    throw new Error(detail || `HTTP ${response.status}`);
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new Error("empty media");
  }
  const headerType = (response.headers.get("content-type") || "").split(";")[0]?.trim() || "";
  return {
    mime: mediaMimeFromPath(path, headerType || "application/octet-stream"),
    buffer,
  };
}

export function playElement(el: HTMLMediaElement): Promise<void> {
  const result = el.play();
  return result == null ? Promise.resolve() : result.then(() => undefined);
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return true;
  if (error instanceof Error) {
    return error.name === "AbortError" || /operation was aborted/i.test(error.message);
  }
  return false;
}

function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

/** Wait until the element can start playback, or time out quietly. */
export function waitForMediaReady(el: HTMLMediaElement, timeoutMs = 60_000): Promise<void> {
  if (el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.removeEventListener("canplay", onReady);
      el.removeEventListener("loadeddata", onReady);
      el.removeEventListener("error", onError);
      fn();
    };
    const onReady = () => finish(() => resolve());
    const onError = () => finish(() => reject(new Error("media error")));
    const timer = window.setTimeout(() => finish(() => resolve()), timeoutMs);
    el.addEventListener("canplay", onReady);
    el.addEventListener("loadeddata", onReady);
    el.addEventListener("error", onError);
  });
}

/**
 * Play an HTTP media URL without racing React's `src={...}` binding.
 * Desktop WebKit/Chromium abort the first play() when React re-applies src;
 * one paint + one AbortError retry covers that without hurting Android.
 */
export async function playHttpSource(el: HTMLMediaElement, url: string): Promise<void> {
  const currentAttr = el.getAttribute("src");
  if (currentAttr !== url) {
    el.pause();
    el.src = url;
  }
  await afterPaint();
  if (el.getAttribute("src") !== url) {
    el.src = url;
  }
  await waitForMediaReady(el).catch(() => undefined);
  try {
    await playElement(el);
  } catch (error) {
    if (!isAbortError(error)) throw error;
    await afterPaint();
    await waitForMediaReady(el).catch(() => undefined);
    await playElement(el);
  }
}
