import { openPath } from "@tauri-apps/plugin-opener";
import { CalendarDays, ExternalLink, FolderOpen, LoaderCircle, RotateCcw } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  pickFolder,
  toolDateArchiveApply,
  toolDateArchivePlan,
  toolDateArchiveUndo,
} from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type {
  DateArchiveApplyResult,
  DateArchiveOptions,
  DateArchivePlan,
} from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function DateArchive() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [options, setOptions] = useState<DateArchiveOptions>({
    source: "exif",
    granularity: "month",
  });
  const [plan, setPlan] = useState<DateArchivePlan | null>(null);
  const [applied, setApplied] = useState<DateArchiveApplyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要归档的文件夹"));
      if (!picked) return;
      setInput(picked.path);
      setLabel(picked.label);
      setPlan(null);
      setApplied(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const makePlan = async () => {
    if (!input) {
      setError(t("请先选择文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolDateArchivePlan(input, options);
      setPlan(next);
      setApplied(null);
      toast(t("预览完成，将归档 {n} 个文件", { n: next.changed }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await toolDateArchiveApply(input, options);
      setApplied(next);
      setPlan(null);
      toast(t("已归档 {n} 个文件", { n: next.moved }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (!applied) return;
    setBusy(true);
    setError("");
    try {
      const next = await toolDateArchiveUndo(applied.undo);
      toast(t("已撤销，恢复 {n} 个文件", { n: next.restored }), "ok");
      setApplied(null);
      setPlan(null);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const optionButton = (
    key: keyof DateArchiveOptions,
    value: string,
    text: string,
  ) => {
    const chosen = options[key] === value;
    return (
      <button
        key={value}
        type="button"
        disabled={busy}
        onClick={() => {
          setOptions((current) => ({ ...current, [key]: value } as DateArchiveOptions));
          setPlan(null);
        }}
        className={[
          "focus-ring min-touch inline-flex items-center rounded-full border px-3 py-1.5 text-[12px] transition",
          chosen ? "border-ember/30 bg-clay text-ember-dark" : "border-line bg-card text-muted hover:text-ink",
        ].join(" ")}
      >
        {t(text)}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("按日期归档")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把散落的文件按拍摄或修改日期放进 年/月 文件夹，先预览再执行，可一键撤销。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("照片优先读取 EXIF 拍摄时间，没有时回退到文件修改时间。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。按日期归档请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择文件夹")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button variant="quiet" size="sm" disabled={!canRun || !input || busy} onClick={() => void makePlan()}>
            <CalendarDays className="size-3.5" strokeWidth={1.75} />
            {t("预览归档")}
          </Button>
          {plan ? (
            <Button
              size="sm"
              disabled={!canRun || busy || plan.conflicts > 0 || plan.changed === 0}
              onClick={() => void apply()}
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CalendarDays className="size-3.5" />}
              {t("执行归档")}
            </Button>
          ) : null}
          {applied ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void undo()}>
              <RotateCcw className="size-3.5" strokeWidth={1.75} />
              {t("撤销归档")}
            </Button>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap gap-4">
          <div>
            <p className="text-[11px] text-muted">{t("日期来源")}</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {optionButton("source", "exif", "EXIF / 修改时间")}
              {optionButton("source", "modified", "仅修改时间")}
            </div>
          </div>
          <div>
            <p className="text-[11px] text-muted">{t("归档粒度")}</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {optionButton("granularity", "month", "年 / 月")}
              {optionButton("granularity", "day", "年 / 月 / 日")}
            </div>
          </div>
        </div>

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : null}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {plan ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("归档预览")}</p>
          <p className="mt-2 text-[13px] text-ink">
            {t("将归档 {n} 个文件，冲突 {c} 个", { n: plan.changed, c: plan.conflicts })}
          </p>
          <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-muted">
            {plan.items.slice(0, 60).map((item) => (
              <li key={item.from} className="flex flex-wrap gap-1.5 break-all">
                <span className={item.conflict ? "text-ember-dark" : "text-soft"}>{item.from}</span>
                <span>→</span>
                <span>{item.to}</span>
              </li>
            ))}
          </ul>
          {plan.items.length > 60 ? (
            <p className="mt-2 text-[11px] text-soft">
              {t("只显示前 60 个，执行时会处理全部 {n} 个。", { n: plan.items.length })}
            </p>
          ) : null}
        </section>
      ) : null}

      {applied ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("归档完成")}</p>
          <p className="mt-2 text-[13px] text-ink">{t("已移动 {n} 个文件。", { n: applied.moved })}</p>
          <p className="mt-2 text-[11px] leading-5 text-muted">
            {t("撤销清单已保存在应用数据目录；关闭应用后仍可回来撤销。")}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void openPath(plan?.root ?? input)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开原文件夹")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
