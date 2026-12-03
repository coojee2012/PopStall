import { listen } from "@tauri-apps/api/event";
import { t } from "../i18n";
import { toolWechatRecognize } from "./api";

/**
 * Parse chat timestamps out of OCR text and drive the native OCR command.
 *
 * Recognition itself lives in Rust (`src-tauri/src/tools/ocr.rs`): Apple Vision
 * on macOS, Windows.Media.Ocr on Windows, ML Kit on Android. The WebView only
 * parses the returned text, so no WASM engine, model download or canvas is
 * involved and every platform uses its own fastest engine.
 */

export type OcrResult = {
  time: string | null;
  text: string;
  error?: string;
};

export type OcrProgress = (done: number, total: number, name: string) => void;

type OcrProgressEvent = {
  done: number;
  total: number;
  name: string;
};

function normalizeDigits(text: string): string {
  let out = "";
  const circled = "①②③④⑤⑥⑦⑧⑨";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0xff10 && code <= 0xff19) {
      out += String.fromCharCode(48 + (code - 0xff10));
    } else if (ch === "O" || ch === "o") {
      out += "0";
    } else if (circled.includes(ch)) {
      out += String(circled.indexOf(ch) + 1);
    } else if (ch === "⑩") {
      out += "10";
    } else {
      out += ch;
    }
  }
  return out;
}

function applyAmpm(hour: number, minute: number, ampm: string): [number, number] {
  if ((ampm === "下午" || ampm === "晚上") && hour < 12) return [hour + 12, minute];
  if ((ampm === "上午" || ampm === "早上") && hour === 12) return [0, minute];
  return [hour, minute];
}

function hit(
  target: Date[],
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): void {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return;
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
    target.push(date);
  }
}

function matchNumber(value: string | undefined): number {
  return value ? Number.parseInt(value, 10) : 0;
}

/** Native OCR is fairly clean, but keep the normalisation for punctuation. */
function normalizeOcrText(text: string): string {
  return normalizeDigits(text)
    .replace(/：/g, ":")
    .replace(/／/g, "/")
    .replace(/[－—–]/g, "-")
    .replace(/曰/g, "日")
    .replace(/\s+/g, "");
}

export function parseChatTimes(text: string, now: Date): Date[] {
  const source = normalizeOcrText(text);
  const hits: Date[] = [];
  const ampm = "(上午|下午|早上|晚上)?";

  let re = new RegExp(`(\\d{4})[/\\-](\\d{1,2})[/\\-](\\d{1,2})\\s*${ampm}\\s*(\\d{1,2}):(\\d{2})`, "g");
  for (const m of source.matchAll(re)) {
    const [hour, minute] = applyAmpm(matchNumber(m[5]), matchNumber(m[6]), m[4] ?? "");
    hit(hits, matchNumber(m[1]), matchNumber(m[2]), matchNumber(m[3]), hour, minute);
  }

  re = new RegExp(`(\\d{4})年(\\d{1,2})月(\\d{1,2})日\\s*${ampm}\\s*(\\d{1,2})?:?(\\d{2})?`, "g");
  for (const m of source.matchAll(re)) {
    const [hour, minute] = applyAmpm(matchNumber(m[5]), matchNumber(m[6]), m[4] ?? "");
    hit(hits, matchNumber(m[1]), matchNumber(m[2]), matchNumber(m[3]), hour, minute);
  }

  re = new RegExp(`(\\d{1,2})月(\\d{1,2})日\\s*${ampm}\\s*(\\d{1,2})?:?(\\d{2})?`, "g");
  for (const m of source.matchAll(re)) {
    const at = m.index ?? 0;
    const before = at > 0 ? source[at - 1] : "";
    if (/[\d年]/.test(before)) continue;
    const [hour, minute] = applyAmpm(matchNumber(m[4]), matchNumber(m[5]), m[3] ?? "");
    hit(hits, now.getFullYear(), matchNumber(m[1]), matchNumber(m[2]), hour, minute);
  }

  re = new RegExp(`(\\d{1,2})/(\\d{1,2})\\s*(上午|下午|早上|晚上)\\s*(\\d{1,2}):(\\d{2})`, "g");
  for (const m of source.matchAll(re)) {
    const [hour, minute] = applyAmpm(matchNumber(m[4]), matchNumber(m[5]), m[3]);
    hit(hits, now.getFullYear(), matchNumber(m[1]), matchNumber(m[2]), hour, minute);
  }

  re = new RegExp(`(今天|昨天)\\s*${ampm}\\s*(\\d{1,2})?:?(\\d{2})?`, "g");
  for (const m of source.matchAll(re)) {
    const base = new Date(now);
    if (m[1] === "昨天") base.setDate(base.getDate() - 1);
    const [hour, minute] = applyAmpm(matchNumber(m[3]), matchNumber(m[4]), m[2] ?? "");
    hit(hits, base.getFullYear(), base.getMonth() + 1, base.getDate(), hour, minute);
  }

  re = new RegExp(`(?:星期|周)([一二三四五六日天])\\s*${ampm}\\s*(\\d{1,2})?:?(\\d{2})?`, "g");
  const weekdays: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
  for (const m of source.matchAll(re)) {
    const base = new Date(now);
    const target = weekdays[m[1]] ?? 0;
    let delta = 1;
    while (base.getDay() !== target || delta === 0) {
      base.setDate(base.getDate() - 1);
      delta += 1;
      if (delta > 8) break;
    }
    const [hour, minute] = applyAmpm(matchNumber(m[3]), matchNumber(m[4]), m[2] ?? "");
    hit(hits, base.getFullYear(), base.getMonth() + 1, base.getDate(), hour, minute);
  }

  re = /(\d{4})[/\\-](\d{1,2})[/\\-](\d{1,2})(\d{1,2})[时点](\d{1,2})?分?/g;
  for (const m of source.matchAll(re)) {
    hit(hits, matchNumber(m[1]), matchNumber(m[2]), matchNumber(m[3]), matchNumber(m[4]), matchNumber(m[5]));
  }
  re = new RegExp(`(\\d{4})年(\\d{1,2})月(\\d{1,2})日${ampm}(\\d{1,2})[时点](\\d{1,2})?分?`, "g");
  for (const m of source.matchAll(re)) {
    const [hour, minute] = applyAmpm(matchNumber(m[5]), matchNumber(m[6]), m[4] ?? "");
    hit(hits, matchNumber(m[1]), matchNumber(m[2]), matchNumber(m[3]), hour, minute);
  }
  re = new RegExp(`(\\d{1,2})月(\\d{1,2})日${ampm}(\\d{1,2})[时点](\\d{1,2})?分?`, "g");
  for (const m of source.matchAll(re)) {
    const [hour, minute] = applyAmpm(matchNumber(m[4]), matchNumber(m[5]), m[3] ?? "");
    hit(hits, now.getFullYear(), matchNumber(m[1]), matchNumber(m[2]), hour, minute);
  }

  if (hits.length === 0) {
    re = /(上午|下午|早上|晚上)(\d{1,2}):(\d{2})/g;
    for (const m of source.matchAll(re)) {
      const [hour, minute] = applyAmpm(matchNumber(m[2]), matchNumber(m[3]), m[1]);
      hit(hits, now.getFullYear(), now.getMonth() + 1, now.getDate(), hour, minute);
    }
  }
  if (hits.length === 0) {
    // A bare HH:MM is still a better sort key than file-name order.
    re = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g;
    for (const m of source.matchAll(re)) {
      hit(hits, now.getFullYear(), now.getMonth() + 1, now.getDate(), matchNumber(m[1]), matchNumber(m[2]));
    }
  }

  return hits;
}

export function formatChatTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Recognize every image with the platform engine; returns path -> OCR detail. */
export async function recognizeChatTimes(
  input: string,
  onProgress: OcrProgress,
): Promise<{ results: Map<string, OcrResult>; engine: string }> {
  const results = new Map<string, OcrResult>();
  const unlisten = await listen<OcrProgressEvent>("wechat-ocr-progress", (event) => {
    const { done, total, name } = event.payload;
    onProgress(done, total, name || t("正在整理结果…"));
  });
  try {
    const batch = await toolWechatRecognize(input);
    const now = new Date();
    for (const item of batch.items) {
      if (item.error) {
        results.set(item.path, { time: null, text: "", error: item.error });
        continue;
      }
      const hits = parseChatTimes(item.text, now);
      const earliest = hits.length > 0
        ? new Date(Math.min(...hits.map((value) => value.getTime())))
        : null;
      results.set(item.path, {
        time: earliest ? formatChatTime(earliest) : null,
        text: item.text,
      });
    }
    return { results, engine: batch.engine };
  } finally {
    unlisten();
  }
}
