import { openPath } from "@tauri-apps/plugin-opener";
import {
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  RotateCcw,
  ScanSearch,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolDedupeRemove, toolDedupeScan } from "../../lib/api";
import { formatBytes, messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { DedupeRemoveResult, DedupeScan } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function DuplicateCleaner() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [scan, setScan] = useState<DedupeScan | null>(null);
  const [removed, setRemoved] = useState<DedupeRemoveResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<"scan" | "remove" | null>(null);
  const [error, setError] = useState("");

  const selectedBytes = useMemo(() => {
    if (!scan) {
      return 0;
    }
    let total = 0;
    for (const group of scan.groups) {
      for (const file of group.files) {
        if (selected.has(file)) {
          total += group.size;
        }
      }
    }
    return total;
  }, [scan, selected]);

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要清理重复文件的文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      setScan(null);
      setRemoved(null);
      setSelected(new Set());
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
    setScan(null);
    setRemoved(null);
    setSelected(new Set());
    try {
      const next = await toolDedupeScan(input);
      setScan(next);
      toast(next.groupCount > 0 ? t("找到 {n} 组重复文件", { n: next.groupCount }) : t("没有找到重复文件"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const selectAllDuplicates = () => {
    if (!scan) {
      return;
    }
    const next = new Set<string>();
    for (const group of scan.groups) {
      for (const file of group.files.slice(1)) {
        next.add(file);
      }
    }
    setSelected(next);
  };

  const toggle = (path: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const runRemove = async () => {
    if (!scan || selected.size === 0) {
      setError(t("先选中要移走的副本。"));
      return;
    }
    setBusy("remove");
    setError("");
    try {
      const result = await toolDedupeRemove(scan.root, Array.from(selected));
      setRemoved(result);
      setSelected(new Set());
      toast(
        result.errors.length === 0
          ? t("已移走 {n} 个副本", { n: result.moved })
          : t("已移走 {n} 个副本，{failed} 个失败", { n: result.moved, failed: result.errors.length }),
        result.errors.length === 0 ? "ok" : "warn",
      );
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

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("重复文件清理")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("按 BLAKE3 找出内容完全相同的文件，把选中的副本移到闪摊回收目录，不会直接删除。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件夹和清理请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第一步 · 扫描文件夹")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy !== null} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy !== null} onClick={() => void runScan()}>
            {busy === "scan" ? <LoaderCircle className="size-3.5 animate-spin" /> : <ScanSearch className="size-3.5" />}
            {busy === "scan" ? t("正在扫描…") : t("查找重复文件")}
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
            {t("会先按文件大小分组，再对同尺寸文件计算 BLAKE3。")}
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("扫描结果")}</p>
            <p className="text-[12px] text-pine">
              {t("可省下 {size}", { size: formatBytes(scan.wastedBytes) })}
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 组重复", { n: scan.groupCount })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 个多余副本", { n: scan.duplicateCount })}
            </span>
            {scan.truncated ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("只检查了前 2000 个文件。")}
              </span>
            ) : null}
          </div>

          {scan.groups.length === 0 ? (
            <p className="mt-3 text-[12px] leading-5 text-muted">{t("这个文件夹里没有内容完全相同的文件。")}</p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="quiet" size="sm" disabled={busy !== null} onClick={selectAllDuplicates}>
                  {t("选中每组重复项")}
                </Button>
                <Button variant="quiet" size="sm" disabled={busy !== null || selected.size === 0} onClick={() => setSelected(new Set())}>
                  {t("清空选择")}
                </Button>
              </div>
              <ul className="plaza-scroll mt-3 flex max-h-[28rem] flex-col gap-3 overflow-y-auto pr-1">
                {scan.groups.map((group) => (
                  <li key={group.digest} className="rounded-xl border border-line bg-sidebar p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-ink">
                        {t("{n} 个相同文件", { n: group.files.length })}
                        <span className="ml-2 font-normal text-soft">{formatBytes(group.size)} / 个</span>
                      </span>
                      <span className="text-[10px] text-soft" title={group.digest}>
                        {group.digest.slice(0, 14)}…
                      </span>
                    </div>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {group.files.map((file, index) => (
                        <li key={file}>
                          <label className="flex cursor-pointer items-start gap-2 rounded-lg px-1 py-1 text-[11px] leading-5 hover:bg-card">
                            <input
                              type="checkbox"
                              className="mt-1 size-3.5 shrink-0 accent-[#b4532a]"
                              checked={selected.has(file)}
                              onChange={() => toggle(file)}
                            />
                            <span className="min-w-0 flex-1 break-all text-muted">{file}</span>
                            {index === 0 ? (
                              <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-[9px] text-pine">
                                {t("建议保留")}
                              </span>
                            ) : null}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant="danger"
              size="sm"
              disabled={!canRun || busy !== null || selected.size === 0}
              onClick={() => void runRemove()}
            >
              {busy === "remove" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              {busy === "remove"
                ? t("正在移走…")
                : t("移走 {n} 个副本（{size}）", { n: selected.size, size: formatBytes(selectedBytes) })}
            </Button>
            <span className="text-[10px] leading-5 text-soft">
              {t("移动后仍可从闪摊回收目录恢复。")}
            </span>
          </div>

          {removed ? (
            <div className="mt-4 rounded-xl border border-line bg-sidebar p-3">
              <p className="text-[12px] leading-5 text-pine">
                {t("已移走 {n} 个副本。", { n: removed.moved })}
              </p>
              <p className="mt-1 break-all text-[11px] leading-5 text-muted">
                {t("回收目录")} · {removed.trash}
              </p>
              {removed.errors.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1 text-[11px] text-ember-dark">
                  {removed.errors.map((item) => (
                    <li key={item} className="break-all">{localizeBackendText(item)}</li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="quiet" size="sm" onClick={() => void open(removed.trash)}>
                  <ExternalLink className="size-3.5" strokeWidth={1.75} />
                  {t("打开回收目录")}
                </Button>
                <Button variant="quiet" size="sm" disabled={busy !== null} onClick={() => void runScan()}>
                  <RotateCcw className="size-3.5" strokeWidth={1.75} />
                  {t("重新扫描")}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
