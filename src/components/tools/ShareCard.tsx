import { save } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, Image, LoaderCircle, Share2 } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { toolShareCardSave, toolShareQrSvg } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const CARD_WIDTH = 1080;
const BASE_HEIGHT = 1350;

export function ShareCard() {
  const platform = usePlatform();
  const canRun = platform === "desktop";
  const [title, setTitle] = useState(() => t("PopStall 分享卡片"));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [qrWarning, setQrWarning] = useState("");

  const generate = async () => {
    if (!code.trim()) {
      setError(t("先粘贴分享码。"));
      return;
    }
    setBusy(true);
    setError("");
    setQrWarning("");
    try {
      const chosen = await save({
        defaultPath: "popstall-share-card.png",
        filters: [{ name: t("PNG 图片"), extensions: ["png"] }],
      });
      if (!chosen) {
        return;
      }
      const trimmedCode = code.trim();
      let qrSvg: string | null = null;
      try {
        qrSvg = await toolShareQrSvg(trimmedCode);
      } catch {
        setQrWarning(t("分享码太长，卡片已保存但没有二维码。"));
      }
      const bytes = await renderCard(title.trim() || t("PopStall 分享卡片"), trimmedCode, qrSvg);
      const output = await toolShareCardSave(chosen, Array.from(bytes));
      setResult(output);
      toast(t("分享卡片已保存"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    try {
      await openPath(result);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("分享卡片")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把摊位名和分享码排成一张图片，方便发到聊天里。生成过程完全在本机完成。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("分享卡片保存目前只在桌面端可用。手机上可以直接复制分享码。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium tracking-wide text-ember">{t("摊位名")}</span>
            <input
              value={title}
              disabled={!canRun || busy}
              onChange={(event) => setTitle(event.target.value)}
              className="focus-ring min-touch w-full rounded-xl border border-line bg-sidebar px-3 py-2 text-[13px] text-ink outline-none placeholder:text-soft"
              placeholder={t("例如：周末旧书摊")}
              maxLength={60}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium tracking-wide text-ember">{t("分享码")}</span>
            <textarea
              value={code}
              disabled={!canRun || busy}
              onChange={(event) => setCode(event.target.value)}
              className="focus-ring min-h-32 w-full resize-y rounded-xl border border-line bg-sidebar px-3 py-2 font-mono text-[12px] leading-5 text-ink outline-none placeholder:text-soft"
              placeholder={t("粘贴访客要用的分享码")}
              spellCheck={false}
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!canRun || busy} onClick={() => void generate()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Share2 className="size-3.5" />}
            {busy ? t("正在生成…") : t("生成并保存卡片")}
          </Button>
          <span className="text-[10px] leading-5 text-soft">
            {t("输出 PNG，长分享码会自动换行。")}
          </span>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {qrWarning ? (
        <p role="status" className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {qrWarning}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("已保存")}</p>
          <p className="mt-2 break-all text-[12px] leading-5 text-muted">{result}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void open()}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开卡片")}
            </Button>
            <span className="inline-flex items-center gap-1 text-[10px] leading-5 text-soft">
              <Image className="size-3" strokeWidth={1.75} />
              {t("PNG · 1080 px 宽")}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}

async function renderCard(title: string, code: string, qrSvg: string | null): Promise<Uint8Array> {
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) {
    throw new Error(t("当前环境无法生成图片"));
  }
  const titleLines = wrapLines(measure, title, "600 68px ui-serif, Georgia, 'Songti SC', serif", 900, 3);
  let codeFont = "500 30px ui-monospace, SFMono-Regular, Menlo, monospace";
  let codeLineHeight = 44;
  let codeLines = wrapLines(measure, code, codeFont, 900);
  if (codeLines.length > 34) {
    codeFont = "500 22px ui-monospace, SFMono-Regular, Menlo, monospace";
    codeLineHeight = 34;
    codeLines = wrapLines(measure, code, codeFont, 900);
  }

  const qrImage = qrSvg
    ? await loadSvgImage(qrSvg).catch(() => null)
    : null;
  const titleTop = 250;
  const titleHeight = titleLines.length * 82;
  const codeTop = titleTop + titleHeight + 72;
  const codeHeight = Math.max(2, codeLines.length) * codeLineHeight + 116;
  const noteY = codeTop + codeHeight + 54;
  const qrSize = 300;
  const qrTop = noteY + 106;
  const height = qrImage
    ? Math.max(BASE_HEIGHT, qrTop + qrSize + 96)
    : Math.max(BASE_HEIGHT, codeTop + codeHeight + 220);

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error(t("当前环境无法生成图片"));
  }

  ctx.fillStyle = "#f4efe4";
  ctx.fillRect(0, 0, CARD_WIDTH, height);
  ctx.fillStyle = "#e9dfcd";
  ctx.beginPath();
  ctx.arc(930, 120, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#d9c7ad";
  ctx.beginPath();
  ctx.arc(80, height - 90, 220, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#b4532a";
  ctx.font = "600 22px ui-sans-serif, system-ui, sans-serif";
  ctx.textBaseline = "top";
  ctx.fillText(t("POPSTALL · 本地分享"), 96, 86);

  ctx.fillStyle = "#28231e";
  ctx.font = "600 68px ui-serif, Georgia, 'Songti SC', serif";
  titleLines.forEach((line, index) => {
    ctx.fillText(line, 96, titleTop + index * 82);
  });

  roundedRect(ctx, 72, codeTop, CARD_WIDTH - 144, codeHeight, 32);
  ctx.fillStyle = "#fffdf8";
  ctx.fill();
  ctx.strokeStyle = "#d8cdbc";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#8b8072";
  ctx.font = "600 18px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(t("分享码 / SHARE CODE"), 112, codeTop + 34);

  ctx.fillStyle = "#3d352d";
  ctx.font = codeFont;
  codeLines.forEach((line, index) => {
    ctx.fillText(line, 112, codeTop + 82 + index * codeLineHeight);
  });

  ctx.fillStyle = "#6e6458";
  ctx.font = "400 24px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(t("打开闪摊 → 访客 → 粘贴分享码"), 96, noteY);
  ctx.fillStyle = "#9a8e7e";
  ctx.font = "400 20px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(t("文件只在设备之间传输，不经过内容服务器。"), 96, noteY + 42);

  if (qrImage) {
    const qrX = (CARD_WIDTH - qrSize) / 2;
    roundedRect(ctx, qrX - 24, qrTop - 24, qrSize + 48, qrSize + 48, 30);
    ctx.fillStyle = "#fffdf8";
    ctx.fill();
    ctx.strokeStyle = "#d8cdbc";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.drawImage(qrImage, qrX, qrTop, qrSize, qrSize);
    ctx.fillStyle = "#6e6458";
    ctx.font = "400 20px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(t("扫码打开分享码"), CARD_WIDTH / 2, qrTop + qrSize + 30);
    ctx.textAlign = "left";
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) {
    throw new Error(t("生成 PNG 失败"));
  }
  return new Uint8Array(await blob.arrayBuffer());
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t("二维码加载失败")));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number,
  maxLines = Number.POSITIVE_INFINITY,
): string[] {
  ctx.font = font;
  const lines: string[] = [];
  let line = "";
  for (const character of Array.from(text)) {
    if (character === "\n") {
      lines.push(line);
      line = "";
      continue;
    }
    const next = line + character;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = character;
    } else {
      line = next;
    }
  }
  if (line || lines.length === 0) {
    lines.push(line);
  }
  if (lines.length <= maxLines) {
    return lines;
  }
  const visible = lines.slice(0, maxLines);
  visible[maxLines - 1] = `${visible[maxLines - 1].slice(0, -1)}…`;
  return visible;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
