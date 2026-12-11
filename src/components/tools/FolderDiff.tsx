import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderSearch, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolFolderDiff } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { FolderDiffResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function FolderDiff() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [left, setLeft] = useState<{ path: string; label: string } | null>(null);
  const [right, setRight] = useState<{ path: string; label: string } | null>(null);
  const [result, setResult] = useState<FolderDiffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async (side: "left" | "right") => {
    try {
      const picked = await pickFolder(t(side === "left" ? "选择左侧文件夹" : "选择右侧文件夹"));
      if (!picked) return;
      if (side === "left") setLeft(picked);
      else setRight(picked);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!left || !right) {
      setError(t("请先选择两个文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolFolderDiff(left.path, right.path);
      setResult(next);
      toast(
        t("对比完成：仅左 {a}，仅右 {b}，内容不同 {c}", {
          a: next.leftOnly.length,
          b: next.rightOnly.length,
          c: next.changed.length,
        }),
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
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("文件夹对比")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("比较两个文件夹，找出只有一边存在或内容不同的文件，生成 HTML 报告。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("用 BLAKE3 校验内容，不只看文件名；两侧各最多对比 10000 个文件。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。文件夹对比请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择两个文件夹")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choose("left")}>
            <FolderSearch className="size-3.5" strokeWidth={1.75} />
            {t("左侧文件夹")}
          </Button>
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choose("right")}>
            <FolderSearch className="size-3.5" strokeWidth={1.75} />
            {t("右侧文件夹")}
          </Button>
          <Button size="sm" disabled={!canRun || !left || !right || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FolderSearch className="size-3.5" />}
            {busy ? t("正在对比…") : t("开始对比")}
          </Button>
        </div>
        <div className="mt-3 flex flex-col gap-1 text-[12px] leading-5 text-muted">
          <p className="break-all">{left ? `${t("左")}：${left.label}` : t("尚未选择左侧文件夹")}</p>
          <p className="break-all">{right ? `${t("右")}：${right.label}` : t("尚未选择右侧文件夹")}</p>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("对比结果")}</p>
          <p className="mt-2 text-[13px] text-ink">
            {t("仅左 {a} · 仅右 {b} · 内容不同 {c} · 相同 {d}", {
              a: result.leftOnly.length,
              b: result.rightOnly.length,
              c: result.changed.length,
              d: result.same,
            })}
          </p>
          {result.leftOnly.length > 0 ? (
            <p className="mt-2 text-[11px] leading-5 text-muted">
              {t("仅左侧：")}{result.leftOnly.slice(0, 8).join("、")}
              {result.leftOnly.length > 8 ? ` …` : ""}
            </p>
          ) : null}
          {result.rightOnly.length > 0 ? (
            <p className="mt-1 text-[11px] leading-5 text-muted">
              {t("仅右侧：")}{result.rightOnly.slice(0, 8).join("、")}
              {result.rightOnly.length > 8 ? ` …` : ""}
            </p>
          ) : null}
          {result.truncated ? (
            <p className="mt-1 text-[11px] text-soft">{t("文件夹较大，每侧仅对比前 10000 个文件。")}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开对比报告")}
            </Button>
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.report)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开 TXT 清单")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
