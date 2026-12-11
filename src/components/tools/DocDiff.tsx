import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FileDiff, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, toolDocDiff } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { DocDiffResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function DocDiff() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [result, setResult] = useState<DocDiffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async (side: "left" | "right") => {
    try {
      const picked = await pickFile(
        t(side === "left" ? "选择旧版文档" : "选择新版文档"),
        ["txt", "md", "pdf", "docx"],
      );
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
      setError(t("请先选择两个文档。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolDocDiff(left, right);
      setResult(next);
      toast(
        t("对比完成：新增 {a} 行，删除 {b} 行", { a: next.added, b: next.removed }),
        "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const name = (value: string) => value.split(/[/\\]/).filter(Boolean).pop() ?? value;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("文档版本对比")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("比较两个文档的文字差异，生成并排的 HTML 报告和一份 TXT 对照。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("支持 TXT、Markdown、PDF 和 DOCX；扫描版 PDF 需要先用 OCR 识别。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。文档对比请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择旧版和新版")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choose("left")}>
            {t("旧版文档")}
          </Button>
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choose("right")}>
            {t("新版文档")}
          </Button>
          <Button size="sm" disabled={!canRun || !left || !right || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileDiff className="size-3.5" strokeWidth={1.75} />}
            {busy ? t("正在对比…") : t("开始对比")}
          </Button>
        </div>
        <div className="mt-3 flex flex-col gap-1 text-[12px] leading-5 text-muted">
          <p className="break-all">{left ? `${t("旧版")}：${name(left)}` : t("尚未选择旧版文档")}</p>
          <p className="break-all">{right ? `${t("新版")}：${name(right)}` : t("尚未选择新版文档")}</p>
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
          <p className="mt-3 text-[12px] leading-6 text-muted">
            {t("新增 {a} 行 · 删除 {b} 行 · 未变 {c} 行", {
              a: result.added,
              b: result.removed,
              c: result.shared,
            })}
          </p>
          {result.truncated ? (
            <p className="mt-1 text-[11px] text-soft">{t("文档较长，仅对比前 20000 行。")}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.html)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开并排报告")}
            </Button>
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.text)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开 TXT 对照")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
