import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderOpen, ListTree, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolIndexGenerate } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { FolderIndexResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function FolderIndex() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<FolderIndexResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要生成索引的文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const generate = async () => {
    if (!input) {
      setError(t("先选择文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolIndexGenerate(input);
      setResult(next);
      toast(t("索引页已生成"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (!result) {
      return;
    }
    try {
      await openPath(result.output);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("文件夹索引")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("给要分享的文件夹生成一个简单的索引页，按图片、文档、音视频和压缩包分组。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件夹和生成索引请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择文件夹")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void generate()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <ListTree className="size-3.5" />}
            {busy ? t("正在生成…") : t("生成索引页")}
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
            {t("会写入 popstall-index.html，不覆盖原来的 index.html。")}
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("索引已生成")}</p>
            <p className="text-[12px] text-pine">{t("收录 {n} 个文件", { n: result.count })}</p>
          </div>
          <p className="mt-2 break-all text-[12px] leading-5 text-muted">{result.output}</p>
          {result.truncated ? (
            <p className="mt-2 rounded-xl bg-clay px-3 py-2 text-[11px] leading-5 text-ember-dark">
              {t("文件太多，只收录了前 5000 个。")}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void open()}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开索引页")}
            </Button>
            <span className="text-[10px] leading-5 text-soft">
              {t("纯 HTML/CSS，不联网，也不执行脚本。")}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
