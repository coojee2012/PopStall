import { openPath } from "@tauri-apps/plugin-opener";
import {
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  ScanSearch,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolAuditClean, toolAuditScan, toolAuditVerify } from "../../lib/api";
import { usePlatform } from "../../lib/platform";
import { cn } from "../../lib/utils";
import type {
  AuditCleanResult,
  AuditIssueKind,
  AuditScan,
  AuditVerifyResult,
} from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Busy = "scan" | "clean" | "verify" | null;

const ISSUE_LABEL: Record<AuditIssueKind, string> = {
  gps: "定位",
  exif: "EXIF",
  xmpIptc: "XMP/IPTC",
  largeFile: "大文件",
  sensitiveName: "文件名",
  readError: "读取",
};

export function ShareAudit() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [scan, setScan] = useState<AuditScan | null>(null);
  const [clean, setClean] = useState<AuditCleanResult | null>(null);
  const [verified, setVerified] = useState<AuditVerifyResult | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState("");

  const reset = () => {
    setScan(null);
    setClean(null);
    setVerified(null);
    setError("");
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要检查的文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      reset();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const runScan = async () => {
    if (!input) {
      setError(t("先选择文件夹。"));
      return;
    }
    setBusy("scan");
    setError("");
    setScan(null);
    setClean(null);
    setVerified(null);
    try {
      const next = await toolAuditScan(input);
      setScan(next);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const runClean = async () => {
    if (!input) {
      setError(t("先扫描文件夹。"));
      return;
    }
    setBusy("clean");
    setError("");
    setVerified(null);
    try {
      const next = await toolAuditClean(input);
      setClean(next);
      toast(t("已生成干净副本"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const runVerify = async (folder: string) => {
    if (!clean) {
      setError(t("先扫描文件夹。"));
      return;
    }
    setBusy("verify");
    setError("");
    setVerified(null);
    try {
      const next = await toolAuditVerify(folder, clean.manifest);
      setVerified(next);
      toast(t("校验完成"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const chooseVerifyFolder = async () => {
    if (!clean) {
      return;
    }
    try {
      const picked = await pickFolder(t("选择要校验的文件夹"));
      if (picked) {
        await runVerify(picked.path);
      }
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const open = async (path: string) => {
    try {
      await openPath(path);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const problemFiles = scan?.files.filter((file) => file.issues.length > 0) ?? [];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("分享体检")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("扫描照片定位、大文件和敏感文件名，生成可直接分享的干净副本。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件夹和扫描请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第一步 · 检查文件夹")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy !== null} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy !== null} onClick={() => void runScan()}>
            {busy === "scan" ? <LoaderCircle className="size-3.5 animate-spin" /> : <ScanSearch className="size-3.5" />}
            {busy === "scan" ? t("正在扫描…") : t("扫描这个文件夹")}
          </Button>
        </div>
        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">{t("先选择一个文件夹，扫描后再生成干净副本。")}</p>
        )}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {scan ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("扫描结果")}</p>
            <p className="text-[12px] text-pine">
              {t("已扫描 {n} 个文件", { n: scan.fileCount })} · {formatBytes(scan.totalBytes)}
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("警告 {n}", { n: scan.warningCount })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("读取问题 {n}", { n: scan.errorCount })}
            </span>
            {scan.truncated ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("只扫描了前 300 个文件；可以分几次检查。")}
              </span>
            ) : null}
          </div>
          {problemFiles.length === 0 ? (
            <p className="mt-3 text-[12px] leading-5 text-muted">
              {t("没有发现明显的定位、元数据或敏感文件名。")}
            </p>
          ) : (
            <ul className="plaza-scroll mt-3 flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
              {problemFiles.map((file) => (
                <li key={file.relativePath} className="rounded-xl border border-line bg-sidebar px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 break-all text-[12px] text-ink">{file.relativePath}</span>
                    <span className="shrink-0 text-[11px] text-soft">{formatBytes(file.bytes)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {file.issues.map((issue, index) => (
                      <span
                        key={`${issue.kind}-${index}`}
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px]",
                          issue.severity === "warning" ? "bg-clay text-ember-dark" : "bg-card text-muted",
                        )}
                        title={localizeBackendText(issue.detail)}
                      >
                        {t(ISSUE_LABEL[issue.kind])} · {localizeBackendText(issue.detail)}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {scan ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("第二步 · 生成干净副本")}</p>
          <p className="mt-2 text-[11px] leading-5 text-soft">
            {t("会去掉照片里的定位和 EXIF 元数据，并写入 BLAKE3 清单。")}
          </p>
          <div className="mt-3">
            <Button size="sm" disabled={!canRun || busy !== null} onClick={() => void runClean()}>
              {busy === "clean" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {busy === "clean" ? t("正在生成…") : t("生成干净副本")}
            </Button>
          </div>
          {clean ? (
            <div className="mt-4 rounded-xl border border-line bg-sidebar p-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                <span className="rounded-full bg-card px-2 py-0.5">
                  {t("已生成 {n} 个文件", { n: clean.fileCount })}
                </span>
                <span className="rounded-full bg-card px-2 py-0.5">
                  {t("清理了 {n} 张照片", { n: clean.sanitizedCount })}
                </span>
                <span className="rounded-full bg-card px-2 py-0.5">{formatBytes(clean.totalBytes)}</span>
              </div>
              <dl className="mt-3 grid gap-1 text-[11px] leading-5">
                <div className="flex min-w-0 gap-2">
                  <dt className="shrink-0 text-soft">{t("副本")}</dt>
                  <dd className="min-w-0 flex-1 break-all text-muted">{clean.output}</dd>
                </div>
                <div className="flex min-w-0 gap-2">
                  <dt className="shrink-0 text-soft">{t("清单")}</dt>
                  <dd className="min-w-0 flex-1 break-all text-muted">{clean.manifest}</dd>
                </div>
                <div className="flex min-w-0 gap-2">
                  <dt className="shrink-0 text-soft">{t("清单摘要")}</dt>
                  <dd className="min-w-0 flex-1 break-all text-muted">{clean.digest}</dd>
                </div>
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="quiet" size="sm" onClick={() => void open(clean.output)}>
                  <ExternalLink className="size-3.5" strokeWidth={1.75} />
                  {t("打开副本")}
                </Button>
                <Button variant="quiet" size="sm" onClick={() => void open(clean.manifest)}>
                  <ExternalLink className="size-3.5" strokeWidth={1.75} />
                  {t("打开清单")}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {clean ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("第三步 · 校验")}</p>
          <p className="mt-2 text-[11px] leading-5 text-soft">
            {t("用清单确认副本里的文件没有被改动。")}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy !== null} onClick={() => void runVerify(clean.output)}>
              {busy === "verify" ? <LoaderCircle className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
              {busy === "verify" ? t("正在校验…") : t("校验这份副本")}
            </Button>
            <Button variant="quiet" size="sm" disabled={busy !== null} onClick={() => void chooseVerifyFolder()}>
              <FolderOpen className="size-3.5" strokeWidth={1.75} />
              {t("校验其他文件夹")}
            </Button>
          </div>
          {verified ? <VerifyResult result={verified} onOpen={open} /> : null}
        </section>
      ) : null}
    </div>
  );
}

function VerifyResult({
  result,
  onOpen,
}: {
  result: AuditVerifyResult;
  onOpen: (path: string) => Promise<void>;
}) {
  const ok = result.missingCount === 0 && result.changedCount === 0 && result.extraCount === 0;
  return (
    <div className="mt-4 rounded-xl border border-line bg-sidebar p-3">
      <p className={cn("text-[12px] leading-5", ok ? "text-pine" : "text-ember-dark")}>
        {ok
          ? t("校验通过：{n} 个文件都一致。", { n: result.verifiedCount })
          : t("有 {missing} 个缺失，{changed} 个改动，{extra} 个多出。", {
              missing: result.missingCount,
              changed: result.changedCount,
              extra: result.extraCount,
            })}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
        <span className="rounded-full bg-card px-2 py-0.5 text-muted">
          {t("缺失 {n}", { n: result.missingCount })}
        </span>
        <span className="rounded-full bg-card px-2 py-0.5 text-muted">
          {t("改动 {n}", { n: result.changedCount })}
        </span>
        <span className="rounded-full bg-card px-2 py-0.5 text-muted">
          {t("多出 {n}", { n: result.extraCount })}
        </span>
        <span className="min-w-0 break-all text-soft" title={result.digest}>
          {t("清单摘要")} · {result.digest.slice(0, 16)}…
        </span>
      </div>
      {result.issues.length > 0 ? (
        <ul className="plaza-scroll mt-3 flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-1">
          {result.issues.map((issue, index) => (
            <li key={`${issue.status}-${issue.path}-${index}`} className="flex min-w-0 items-center gap-2 text-[11px]">
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5",
                  issue.status === "extra" ? "bg-card text-muted" : "bg-clay text-ember-dark",
                )}
              >
                {issue.status === "missing" ? t("缺少文件") : issue.status === "changed" ? t("文件被改动") : t("多出的文件")}
              </span>
              <span className="min-w-0 flex-1 break-all text-muted">{issue.path}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-3">
        <Button variant="quiet" size="sm" onClick={() => void onOpen(result.root)}>
          <ExternalLink className="size-3.5" strokeWidth={1.75} />
          {t("打开副本")}
        </Button>
      </div>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${Math.round(value)} ${units[unit]}` : `${value.toFixed(1)} ${units[unit]}`;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
