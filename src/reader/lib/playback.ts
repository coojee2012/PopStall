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
