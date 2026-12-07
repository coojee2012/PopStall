import { openPath } from "@tauri-apps/plugin-opener";
import {
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolPreflightClean, toolPreflightScan } from "../../lib/api";
import { formatBytes, messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { PreflightCleanResult, PreflightIssue, PreflightScan } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const KIND_LABEL: Record<PreflightIssue["kind"], string> = {
  junk: "系统垃圾",
  emptyDir: "空文件夹",
  unsafeName: "不安全文件名",
  largeFile: "大文件",
  sensitiveName: "敏感文件名",
  exif: "EXIF",
  gps: "定位",
  xmpIptc: "XMP/IPTC",
  readError: "读取",
};

export function Preflight() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [scan, setScan] = useState<PreflightScan | null>(null);
  const [cleaned, setCleaned] = useState<PreflightCleanResult | null>(null);
  const [busy, setBusy] = useState<"scan" | "clean" | null>(null);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要体检的文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      setScan(null);
      setCleaned(null);
      setError("");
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
    setCleaned(null);
    try {
      const next = await toolPreflightScan(input);
      setScan(next);
      toast(
        next.issueCount > 0
          ? t("体检完成，发现 {n} 个问题", { n: next.issueCount })
          : t("体检完成，没有发现明显问题"),
        next.issueCount > 0 ? "warn" : "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const runClean = async () => {
    if (!scan) {
      return;
    }
    setBusy("clean");
    setError("");
    try {
      const result = await toolPreflightClean(scan.root);
      setCleaned(result);
      toast(
        result.errors.length === 0
          ? t("已自动处理 {n} 项", {
              n: result.movedJunk + result.removedEmptyDirs + result.renamed,
            })
          : t("自动处理完成，{failed} 个失败", { failed: result.errors.length }),
        result.errors.length === 0 ? "ok" : "warn",
      );
      const next = await toolPreflightScan(scan.root);
      setScan(next);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const open = async (path: string) => {
    try {
      await openPath(path);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const autoFixed = cleaned ? cleaned.movedJunk + cleaned.removedEmptyDirs + cleaned.renamed : 0;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("发布前体检")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("分享前检查系统垃圾、空文件夹、跨平台文件名、大文件、敏感文件名和照片元数据。只在本机处理。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件夹和清理请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第一步 · 选择文件夹")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy !== null} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy !== null} onClick={() => void runScan()}>
            {busy === "scan" ? <LoaderCircle className="size-3.5 animate-spin" /> : <ScanSearch className="size-3.5" />}
            {busy === "scan" ? t("正在体检…") : t("开始体检")}
          </Button>
        </div>
        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {t("会先快速检查，再列出可以自动修复和需要你确认的项目。")}
          </p>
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("体检结果")}</p>
            <p className={scan.fixableCount > 0 ? "text-[12px] text-ember-dark" : "text-[12px] text-pine"}>
              {scan.fixableCount > 0
                ? t("{n} 项可以自动修复", { n: scan.fixableCount })
                : t("没有可以自动修复的项目")}
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 个文件", { n: scan.fileCount })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 个文件夹", { n: scan.directoryCount })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("共 {size}", { size: formatBytes(scan.totalBytes) })}
            </span>
            {scan.junkCount > 0 ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("系统垃圾 {n}", { n: scan.junkCount })}
              </span>
            ) : null}
            {scan.emptyDirCount > 0 ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("空文件夹 {n}", { n: scan.emptyDirCount })}
              </span>
            ) : null}
            {scan.unsafeNameCount > 0 ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("不安全文件名 {n}", { n: scan.unsafeNameCount })}
              </span>
            ) : null}
            {scan.largeFileCount > 0 ? (
              <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
                {t("大文件 {n}", { n: scan.largeFileCount })}
              </span>
            ) : null}
            {scan.sensitiveCount > 0 ? (
              <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
                {t("敏感文件名 {n}", { n: scan.sensitiveCount })}
              </span>
            ) : null}
            {scan.metadataCount > 0 ? (
              <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
                {t("照片元数据 {n}", { n: scan.metadataCount })}
              </span>
            ) : null}
            {scan.truncated ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("只检查了前 5000 个文件。")}
              </span>
            ) : null}
          </div>

          {scan.issues.length === 0 ? (
            <p className="mt-3 text-[12px] leading-5 text-muted">{t("没有发现明显问题，可以放心分享。")}</p>
          ) : (
            <ul className="plaza-scroll mt-3 flex max-h-[30rem] flex-col gap-2 overflow-y-auto pr-1">
              {scan.issues.map((issue, index) => (
                <li key={`${issue.kind}-${issue.path}-${index}`} className="rounded-xl border border-line bg-sidebar p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-card px-2 py-0.5 text-[9px] text-ember-dark">
                      {t(KIND_LABEL[issue.kind])}
                    </span>
                    {issue.fixable ? (
                      <span className="rounded-full bg-card px-2 py-0.5 text-[9px] text-pine">
                        {t("可自动修复")}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 break-all text-[11px] leading-5 text-muted">{issue.path}</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-muted">{localizeBackendText(issue.detail)}</p>
                  {issue.suggested ? (
                    <p className="mt-1 break-all text-[10px] leading-5 text-soft">
                      {t("建议改名为：{name}", { name: issue.suggested })}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant="danger"
              size="sm"
              disabled={!canRun || busy !== null || scan.fixableCount === 0}
              onClick={() => void runClean()}
            >
              {busy === "clean" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              {busy === "clean" ? t("正在处理…") : t("自动清理可修复项")}
            </Button>
            <span className="text-[10px] leading-5 text-soft">
              {t("垃圾会移到闪摊回收目录；文件名只做保守修复。")}
            </span>
          </div>

          {cleaned ? (
            <div className="mt-4 rounded-xl border border-line bg-sidebar p-3">
              <p className="text-[12px] leading-5 text-pine">
                {t("已处理 {n} 项。", { n: autoFixed })}
              </p>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                {t("移走垃圾 {junk} · 删除空文件夹 {empty} · 重命名 {renamed}", {
                  junk: cleaned.movedJunk,
                  empty: cleaned.removedEmptyDirs,
                  renamed: cleaned.renamed,
                })}
              </p>
              {cleaned.trash ? (
                <p className="mt-1 break-all text-[11px] leading-5 text-muted">
                  {t("回收目录")} · {cleaned.trash}
                </p>
              ) : null}
              {cleaned.errors.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1 text-[11px] text-ember-dark">
                  {cleaned.errors.map((item) => (
                    <li key={item} className="break-all">{localizeBackendText(item)}</li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {cleaned.trash ? (
                  <Button variant="quiet" size="sm" onClick={() => void open(cleaned.trash)}>
                    <ExternalLink className="size-3.5" strokeWidth={1.75} />
                    {t("打开回收目录")}
                  </Button>
                ) : null}
                <Button variant="quiet" size="sm" disabled={busy !== null} onClick={() => void runScan()}>
                  <RotateCcw className="size-3.5" strokeWidth={1.75} />
                  {t("重新扫描")}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-ember" strokeWidth={1.6} />
          <p className="text-[11px] leading-5 text-muted">
            {t("体检只做本地检查。大文件、敏感文件名和照片元数据需要你确认后再分享。")}
          </p>
        </div>
      </section>
    </div>
  );
}
