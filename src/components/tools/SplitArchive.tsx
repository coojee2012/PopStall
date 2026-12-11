import { openPath } from "@tauri-apps/plugin-opener";
import { Combine, ExternalLink, FileArchive, LoaderCircle, Scissors } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolSplitArchive } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { SplitArchiveResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "split" | "join";

export function SplitArchive() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("split");
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [partMb, setPartMb] = useState(20);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [result, setResult] = useState<SplitArchiveResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const switchMode = (next: Mode) => {
    setMode(next);
    setInput("");
    setLabel("");
    setResult(null);
    setError("");
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要分卷的文件夹"));
      if (!picked) return;
      setInput(picked.path);
      setLabel(picked.label);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const chooseFile = async () => {
    try {
      const picked = await pickFile(t("选择要分卷的文件"), []);
      if (!picked) return;
      setInput(picked);
      setLabel(picked.split(/[/\\]/).filter(Boolean).pop() ?? picked);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("请先选择要处理的文件或文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolSplitArchive(input, {
        mode,
        partMb: mode === "split" ? partMb : 20,
        password,
      });
      setResult(next);
      toast(
        t(mode === "split" ? "已分成 {n} 卷" : "已合并 {n} 卷", { n: next.parts }),
        "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("大文件分卷压缩")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把一个大文件或文件夹压成多个小卷，方便发邮件；也可以把分卷合并回 ZIP。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("可给每一卷单独加密，合并时输入同一密码即可；密码不会保存。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。分卷压缩请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {[
          { id: "split" as Mode, label: t("分卷压缩"), icon: Scissors },
          { id: "join" as Mode, label: t("合并分卷"), icon: Combine },
        ].map((item) => {
          const Icon = item.icon;
          const chosen = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => switchMode(item.id)}
              className={[
                "focus-ring min-touch inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition",
                chosen ? "border-ember/30 bg-clay text-ember-dark" : "border-line bg-card text-muted hover:text-ink",
              ].join(" ")}
            >
              <Icon className="size-3.5" strokeWidth={1.75} />
              {item.label}
            </button>
          );
        })}
      </div>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FileArchive className="size-3.5" strokeWidth={1.75} />
            {mode === "split" ? t("选择文件夹") : t("选择分卷所在文件夹")}
          </Button>
          {mode === "split" ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
              <FileArchive className="size-3.5" strokeWidth={1.75} />
              {t("选择单个文件")}
            </Button>
          ) : null}
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileArchive className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
        </div>

        {mode === "split" ? (
          <label className="mt-3 block max-w-xs text-[11px] text-muted">
            {t("每卷大小（MB）")}
            <input
              type="number"
              min={1}
              max={100}
              value={partMb}
              disabled={!canRun || busy}
              onChange={(event) => setPartMb(Number(event.target.value))}
              className="focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
            />
          </label>
        ) : null}

        <label className="mt-3 block max-w-sm text-[11px] text-muted">
          {t("密码（留空则不加密）")}
          <div className="mt-1.5 flex items-center gap-2">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              disabled={!canRun || busy}
              onChange={(event) => setPassword(event.target.value)}
              className="focus-ring min-touch min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowPassword((value) => !value)}
              className="focus-ring min-touch rounded-full border border-line px-3 py-2 text-[11px] text-muted"
            >
              {showPassword ? t("隐藏") : t("显示")}
            </button>
          </div>
        </label>

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {mode === "join"
              ? t("合并会按分卷编号拼接；加密分卷需要同一密码。合并后得到 ZIP，可再用「压缩与加密」解压。")
              : t("每卷 1-100 MB；输出在原文件夹旁的「整理」文件夹，原文件不动。")}
          </p>
        )}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("处理结果")}</p>
          <p className="mt-2 text-[13px] text-ink">
            {t("{n} 卷 · {size}", { n: result.parts, size: `${(result.bytes / 1024 / 1024).toFixed(1)} MB` })}
          </p>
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
