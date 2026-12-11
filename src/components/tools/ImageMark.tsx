import { openPath } from "@tauri-apps/plugin-opener";
import { Droplets, ExternalLink, FolderOpen, Images, LoaderCircle, Upload } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolImageMark } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { ImageMarkOptions, ImageMarkResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "watermark" | "stitch";

export function ImageMark() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("watermark");
  const [options, setOptions] = useState<ImageMarkOptions>({
    mode: "watermark",
    text: "PopStall",
    fontPath: "",
    fontSize: 36,
    opacity: 45,
    color: "white",
    position: "bottom-right",
    direction: "vertical",
    gap: 16,
    width: 0,
    background: "white",
  });
  const [input, setInput] = useState("");
  const [result, setResult] = useState<ImageMarkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof ImageMarkOptions>(key: K, value: ImageMarkOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
    setResult(null);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    update("mode", next);
    setError("");
  };

  const choose = async (folder: boolean) => {
    try {
      if (folder) {
        const picked = await pickFolder(t("选择图片文件夹"));
        if (!picked) return;
        setInput(picked.path);
      } else {
        const picked = await pickFile(t("选择图片"), ["jpg", "jpeg", "png", "webp"]);
        if (!picked) return;
        setInput(picked);
      }
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("请先选择文件或文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolImageMark(input, options);
      setResult(next);
      toast(t("已生成 {n} 张图片", { n: next.outputs.length }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const fieldClass =
    "focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink";
  const positionLabels: { id: ImageMarkOptions["position"]; label: string }[] = [
    { id: "bottom-right", label: t("右下") },
    { id: "bottom-left", label: t("左下") },
    { id: "top-right", label: t("右上") },
    { id: "top-left", label: t("左上") },
    { id: "center", label: t("居中") },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("图片水印与长图拼接")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("给图片批量加文字水印，或把多张图片拼成一张长图。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("使用本机字体渲染；输出 PNG，原图不动。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。图片处理请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {(["watermark", "stitch"] as Mode[]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => switchMode(item)}
            className={[
              "focus-ring min-touch inline-flex items-center rounded-full border px-3 py-1.5 text-[12px] transition",
              mode === item
                ? "border-ember/30 bg-clay text-ember-dark"
                : "border-line bg-card text-muted hover:text-ink",
            ].join(" ")}
          >
            {item === "watermark" ? t("文字水印") : t("长图拼接")}
          </button>
        ))}
      </div>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="button" variant="quiet" disabled={busy || !canRun} onClick={() => choose(false)}>
            <Upload className="size-3.5" /> {t("选择单个文件")}
          </Button>
          <Button type="button" variant="quiet" disabled={busy || !canRun} onClick={() => choose(true)}>
            <FolderOpen className="size-3.5" /> {t("选择文件夹")}
          </Button>
          {input ? <span className="max-w-full truncate text-[11px] text-muted">{input}</span> : null}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {mode === "watermark" ? (
            <>
              <label className="text-[12px] text-muted sm:col-span-2">
                {t("水印文字")}
                <input className={fieldClass} value={options.text} onChange={(event) => update("text", event.target.value)} />
              </label>
              <label className="text-[12px] text-muted">
                {t("字体大小（像素）")}
                <input type="number" min={8} max={240} className={fieldClass} value={options.fontSize} onChange={(event) => update("fontSize", Number(event.target.value))} />
              </label>
              <label className="text-[12px] text-muted">
                {t("不透明度（%）")}
                <input type="number" min={0} max={100} className={fieldClass} value={options.opacity} onChange={(event) => update("opacity", Number(event.target.value))} />
              </label>
              <label className="text-[12px] text-muted">
                {t("颜色")}
                <select className={fieldClass} value={options.color} onChange={(event) => update("color", event.target.value as ImageMarkOptions["color"])}>
                  <option value="white">{t("白色")}</option>
                  <option value="black">{t("黑色")}</option>
                  <option value="ember">{t("暖橙")}</option>
                  <option value="blue">{t("蓝色")}</option>
                </select>
              </label>
              <label className="text-[12px] text-muted">
                {t("字体路径（可留空）")}
                <input className={fieldClass} placeholder="C:\\Windows\\Fonts\\simhei.ttf" value={options.fontPath} onChange={(event) => update("fontPath", event.target.value)} />
              </label>
              <div className="text-[12px] text-muted sm:col-span-2">
                {t("位置")}
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {positionLabels.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => update("position", item.id)}
                      className={[
                        "focus-ring min-touch rounded-full border px-3 py-1.5 text-[11px] transition",
                        options.position === item.id
                          ? "border-ember/30 bg-clay text-ember-dark"
                          : "border-line bg-card text-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="text-[12px] text-muted sm:col-span-2">
                {t("拼接方向")}
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {([
                    { id: "vertical" as const, label: t("上下拼接") },
                    { id: "horizontal" as const, label: t("左右拼接") },
                  ]).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => update("direction", item.id)}
                      className={[
                        "focus-ring min-touch rounded-full border px-3 py-1.5 text-[11px] transition",
                        options.direction === item.id
                          ? "border-ember/30 bg-clay text-ember-dark"
                          : "border-line bg-card text-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="text-[12px] text-muted">
                {t("统一宽度（像素，0 表示原尺寸）")}
                <input type="number" min={0} max={6000} className={fieldClass} value={options.width} onChange={(event) => update("width", Number(event.target.value))} />
              </label>
              <label className="text-[12px] text-muted">
                {t("间距（像素）")}
                <input type="number" min={0} max={200} className={fieldClass} value={options.gap} onChange={(event) => update("gap", Number(event.target.value))} />
              </label>
              <label className="text-[12px] text-muted">
                {t("背景色")}
                <select className={fieldClass} value={options.background} onChange={(event) => update("background", event.target.value as ImageMarkOptions["background"])}>
                  <option value="white">{t("白色")}</option>
                  <option value="black">{t("黑色")}</option>
                </select>
              </label>
            </>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy || !canRun || !input} onClick={run}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : mode === "watermark" ? <Droplets className="size-3.5" /> : <Images className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
          {error ? <span className="text-[12px] text-ember-dark">{localizeBackendText(error)}</span> : null}
        </div>
      </section>

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[13px] font-medium text-ink">{t("处理结果")}</p>
          <ul className="mt-3 space-y-1.5">
            {result.outputs.map((item) => (
              <li key={item.output} className="flex items-center gap-2 text-[12px]">
                <span className="truncate text-muted">{item.name} · {item.width}×{item.height}</span>
                <button type="button" className="inline-flex items-center gap-1 text-ember hover:underline" onClick={() => openPath(item.output)}>
                  <ExternalLink className="size-3.5" /> {t("打开")}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="mt-3 inline-flex items-center gap-1 text-[12px] text-ember hover:underline" onClick={() => openPath(result.output)}>
            <FolderOpen className="size-3.5" /> {t("打开输出位置")}
          </button>
          {result.errors.length ? (
            <ul className="mt-3 space-y-1 text-[11px] text-ember-dark">
              {result.errors.map((item, index) => <li key={index}>{localizeBackendText(item)}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
