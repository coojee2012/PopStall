import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderOpen, LoaderCircle, PencilLine, RotateCcw } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  pickFolder,
  toolRenameApply,
  toolRenamePlan,
  toolRenameUndo,
} from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { RenameApplyResult, RenameOptions, RenamePlan } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const DEFAULT_OPTIONS: RenameOptions = {
  prefix: "",
  suffix: "",
  find: "",
  replace: "",
  sequence: false,
  start: 1,
  padding: 3,
};

const inputClass =
  "focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink placeholder:text-soft";

export function BatchRename() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [options, setOptions] = useState<RenameOptions>(DEFAULT_OPTIONS);
  const [plan, setPlan] = useState<RenamePlan | null>(null);
  const [applied, setApplied] = useState<RenameApplyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = (patch: Partial<RenameOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    setPlan(null);
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要批量重命名的文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      setPlan(null);
      setApplied(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const preview = async () => {
    if (!input) {
      setError(t("先选择文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolRenamePlan(input, options);
      setPlan(next);
      toast(
        next.conflicts > 0
          ? t("预览完成，有 {n} 个文件名冲突", { n: next.conflicts })
          : t("预览完成，将重命名 {n} 个文件", { n: next.changed }),
        next.conflicts > 0 ? "warn" : "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!input || !plan || plan.conflicts > 0 || plan.changed === 0) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolRenameApply(input, options);
      setApplied(next);
      setPlan(null);
      toast(t("已重命名 {n} 个文件", { n: next.renamed }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (!applied) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolRenameUndo(applied.undo);
      setApplied(null);
      setPlan(null);
      toast(t("已撤销，恢复 {n} 个文件", { n: next.restored }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (!input) {
      return;
    }
    try {
      await openPath(input);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const items = applied?.items ?? plan?.items ?? [];
  const conflicts = plan?.conflicts ?? 0;
  const changed = plan?.changed ?? applied?.renamed ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("批量重命名")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("按前缀、后缀、查找替换和序号批量改名。先预览，确认不会覆盖已有文件后再执行。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("只改文件名，不改文件夹；执行后会生成撤销清单，可以一键恢复。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件夹和重命名请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择文件夹")}</p>
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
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
            {t("会处理文件夹里的文件，并按相对路径显示预览。")}
          </p>
        )}
      </section>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("命名规则")}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-[11px] text-muted">
            {t("前缀")}
            <input
              value={options.prefix}
              disabled={!canRun || busy}
              onChange={(event) => update({ prefix: event.target.value })}
              placeholder={t("例如：2026-")}
              className={inputClass}
            />
          </label>
          <label className="block text-[11px] text-muted">
            {t("后缀")}
            <input
              value={options.suffix}
              disabled={!canRun || busy}
              onChange={(event) => update({ suffix: event.target.value })}
              placeholder={t("例如：-final")}
              className={inputClass}
            />
          </label>
          <label className="block text-[11px] text-muted">
            {t("查找")}
            <input
              value={options.find}
              disabled={!canRun || busy}
              onChange={(event) => update({ find: event.target.value })}
              placeholder={t("留空表示不替换")}
              className={inputClass}
            />
          </label>
          <label className="block text-[11px] text-muted">
            {t("替换为")}
            <input
              value={options.replace}
              disabled={!canRun || busy}
              onChange={(event) => update({ replace: event.target.value })}
              placeholder={t("留空表示删除")}
              className={inputClass}
            />
          </label>
        </div>

        <label className="mt-4 flex items-center gap-2 text-[12px] text-muted">
          <input
            type="checkbox"
            checked={options.sequence}
            disabled={!canRun || busy}
            onChange={(event) => update({ sequence: event.target.checked })}
            className="size-3.5 rounded border-line"
          />
          {t("追加序号")}
        </label>
        {options.sequence ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-[11px] text-muted">
              {t("起始数字")}
              <input
                type="number"
                min={1}
                value={options.start}
                disabled={!canRun || busy}
                onChange={(event) => update({ start: Math.max(1, Number(event.target.value) || 1) })}
                className={inputClass}
              />
            </label>
            <label className="block text-[11px] text-muted">
              {t("补零位数")}
              <input
                type="number"
                min={1}
                max={8}
                value={options.padding}
                disabled={!canRun || busy}
                onChange={(event) =>
                  update({ padding: Math.min(8, Math.max(1, Number(event.target.value) || 1)) })
                }
                className={inputClass}
              />
            </label>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || !input || busy} onClick={() => void preview()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <PencilLine className="size-3.5" />}
            {t("预览重命名")}
          </Button>
          <Button
            size="sm"
            disabled={!canRun || !input || busy || !plan || plan.conflicts > 0 || plan.changed === 0}
            onClick={() => void apply()}
          >
            {t("执行重命名")}
          </Button>
          {applied ? (
            <Button variant="quiet" size="sm" disabled={busy} onClick={() => void undo()}>
              <RotateCcw className="size-3.5" strokeWidth={1.75} />
              {t("撤销上一次")}
            </Button>
          ) : null}
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {plan || applied ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">
              {applied ? t("已执行") : t("预览")}
            </p>
            <p className="text-[12px] text-pine">
              {applied ? t("已重命名 {n} 个", { n: applied.renamed }) : t("将修改 {n} 个", { n: changed })}
            </p>
          </div>
          {conflicts > 0 ? (
            <p className="mt-2 rounded-xl bg-clay px-3 py-2 text-[11px] leading-5 text-ember-dark">
              {t("有 {n} 个目标文件名冲突，不能执行。请调整规则或先处理同名文件。", { n: conflicts })}
            </p>
          ) : null}
          {items.length === 0 ? (
            <p className="mt-3 text-[12px] leading-5 text-soft">{t("没有文件需要重命名。")}</p>
          ) : (
            <ul className="mt-3 flex max-h-64 flex-col gap-1 overflow-y-auto text-[11px] leading-5 text-muted">
              {items.slice(0, 60).map((item) => (
                <li key={`${item.from}-${item.to}`} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 break-all">{item.oldName}</span>
                  <span className="shrink-0 text-soft">→</span>
                  <span className="min-w-0 flex-1 break-all text-ink">{item.newName}</span>
                  {item.conflict ? (
                    <span className="shrink-0 rounded-full bg-clay px-2 py-0.5 text-[10px] text-ember-dark">
                      {t("冲突")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {items.length > 60 ? (
            <p className="mt-2 text-[11px] leading-5 text-soft">
              {t("只显示前 60 个，执行时会处理全部 {n} 个。", { n: items.length })}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void open()}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开文件夹")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
