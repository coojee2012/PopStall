import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderOpen, LoaderCircle, QrCode, Upload } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolQrBatch } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { QrBatchOptions, QrBatchResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "text" | "wifi" | "csv";

export function QrBatchTool() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("text");
  const [options, setOptions] = useState<QrBatchOptions>({
    mode: "text",
    text: "",
    ssid: "",
    password: "",
    auth: "WPA",
    nameColumn: "",
    textColumn: "",
    format: "svg",
    label: "",
  });
  const [input, setInput] = useState("");
  const [inputLabel, setInputLabel] = useState("");
  const [result, setResult] = useState<QrBatchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof QrBatchOptions>(key: K, value: QrBatchOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
    setResult(null);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    update("mode", next);
    setInput("");
    setInputLabel("");
    setError("");
  };

  const chooseCsv = async () => {
    try {
      const picked = await pickFile(t("选择二维码内容 CSV"), ["csv"]);
      if (!picked) return;
      setInput(picked);
      setInputLabel(picked.split(/[/\\]/).filter(Boolean).pop() ?? picked);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择输出文件夹（可留空）"));
      if (!picked) return;
      setInput(picked.path);
      setInputLabel(picked.label);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (mode === "csv" && !input) {
      setError(t("请先选择 CSV 文件。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolQrBatch(input, options);
      setResult(next);
      toast(t("已生成 {n} 个二维码", { n: next.files }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const fieldClass =
    "focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink";

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("二维码生成")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把文字、Wi-Fi 信息或 CSV 清单批量生成二维码，导出 PNG 或 SVG。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("全部在本机生成，内容不会上传到任何在线二维码服务。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。二维码生成请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {[
          { id: "text" as Mode, label: t("文字 / 网址") },
          { id: "wifi" as Mode, label: "Wi-Fi" },
          { id: "csv" as Mode, label: t("CSV 批量") },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={busy}
            onClick={() => switchMode(item.id)}
            className={[
              "focus-ring min-touch inline-flex items-center rounded-full border px-3 py-1.5 text-[12px] transition",
              mode === item.id
                ? "border-ember/30 bg-clay text-ember-dark"
                : "border-line bg-card text-muted hover:text-ink",
            ].join(" ")}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        {mode === "csv" ? (
          <>
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择 CSV")}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseCsv()}>
                <Upload className="size-3.5" strokeWidth={1.75} />
                {t("选择 CSV")}
              </Button>
              <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
                {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <QrCode className="size-3.5" />}
                {busy ? t("正在生成…") : t("生成二维码")}
              </Button>
            </div>
            {input ? (
              <p className="mt-3 break-all text-[12px] leading-5 text-muted">{inputLabel}</p>
            ) : (
              <p className="mt-3 text-[12px] leading-5 text-soft">
                {t("CSV 每行一个二维码；可指定名称列和内容列，留空时取前两列。")}
              </p>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-[11px] text-muted">
                {t("名称列（可留空）")}
                <input value={options.nameColumn} disabled={busy} onChange={(event) => update("nameColumn", event.target.value)} className={fieldClass} placeholder={t("例如：名称")} />
              </label>
              <label className="block text-[11px] text-muted">
                {t("内容列（可留空）")}
                <input value={options.textColumn} disabled={busy} onChange={(event) => update("textColumn", event.target.value)} className={fieldClass} placeholder={t("例如：网址")} />
              </label>
            </div>
          </>
        ) : (
          <>
            <p className="text-[11px] font-medium tracking-wide text-ember">
              {mode === "text" ? t("输入内容") : "Wi-Fi"}
            </p>
            {mode === "text" ? (
              <label className="mt-3 block text-[11px] text-muted">
                {t("文字或网址")}
                <textarea
                  value={options.text}
                  disabled={busy}
                  onChange={(event) => update("text", event.target.value)}
                  rows={3}
                  className={fieldClass}
                  placeholder="https://example.com"
                />
              </label>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-[11px] text-muted">
                  {t("Wi-Fi 名称")}
                  <input value={options.ssid} disabled={busy} onChange={(event) => update("ssid", event.target.value)} className={fieldClass} />
                </label>
                <label className="block text-[11px] text-muted">
                  {t("Wi-Fi 密码")}
                  <input value={options.password} disabled={busy} onChange={(event) => update("password", event.target.value)} className={fieldClass} />
                </label>
                <label className="block text-[11px] text-muted">
                  {t("加密方式")}
                  <select value={options.auth} disabled={busy} onChange={(event) => update("auth", event.target.value)} className={fieldClass}>
                    <option value="WPA">WPA / WPA2</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">{t("无密码")}</option>
                  </select>
                </label>
              </div>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-[11px] text-muted">
                {t("文件名（可留空）")}
                <input value={options.label} disabled={busy} onChange={(event) => update("label", event.target.value)} className={fieldClass} />
              </label>
              <div>
                <p className="text-[11px] text-muted">{t("输出格式")}</p>
                <div className="mt-1.5 flex gap-2">
                  {(["svg", "png"] as const).map((format) => (
                    <button
                      key={format}
                      type="button"
                      disabled={busy}
                      onClick={() => update("format", format)}
                      className={[
                        "focus-ring min-touch rounded-full border px-3 py-2 text-[11px] transition",
                        options.format === format
                          ? "border-ember/30 bg-clay text-ember-dark"
                          : "border-line bg-card text-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {format.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
                <FolderOpen className="size-3.5" strokeWidth={1.75} />
                {t("指定输出文件夹（可留空）")}
              </Button>
              <Button size="sm" disabled={!canRun || busy} onClick={() => void run()}>
                {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <QrCode className="size-3.5" />}
                {busy ? t("正在生成…") : t("生成二维码")}
              </Button>
            </div>
            {inputLabel ? <p className="mt-3 break-all text-[12px] leading-5 text-muted">{inputLabel}</p> : null}
          </>
        )}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("生成结果")}</p>
          <p className="mt-2 text-[13px] text-ink">{t("已生成 {n} 个二维码", { n: result.files })}</p>
          <p className="mt-2 break-all text-[11px] leading-5 text-muted">{result.output}</p>
          {result.errors.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {result.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出位置")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
