import { openPath } from "@tauri-apps/plugin-opener";
import {
  Archive,
  ExternalLink,
  FileArchive,
  FolderOpen,
  KeyRound,
  LoaderCircle,
  Lock,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  pickFile,
  pickFolder,
  toolArchivePack,
  toolArchiveUnpack,
  toolCryptoDecrypt,
  toolCryptoEncrypt,
} from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { ArchiveResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "pack" | "unpack" | "encrypt" | "decrypt";

const MODES: { id: Mode; label: string; icon: typeof Archive }[] = [
  { id: "pack", label: "压缩成 ZIP", icon: Archive },
  { id: "unpack", label: "解压 ZIP", icon: FileArchive },
  { id: "encrypt", label: "文件加密", icon: Lock },
  { id: "decrypt", label: "文件解密", icon: Unlock },
];

export function ArchiveTool() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("pack");
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [result, setResult] = useState<ArchiveResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isCrypto = mode === "encrypt" || mode === "decrypt";
  const needsFile = mode === "unpack" || mode === "decrypt";

  const switchMode = (next: Mode) => {
    setMode(next);
    setInput("");
    setLabel("");
    setResult(null);
    setError("");
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择文件夹"));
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
      const picked = await pickFile(
        mode === "unpack" ? t("选择 ZIP 压缩包") : t("选择加密文件"),
        mode === "unpack" ? ["zip"] : ["enc"],
      );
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
      setError(t("先选择文件或文件夹。"));
      return;
    }
    if (isCrypto && !password) {
      setError(t("请输入密码。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = isCrypto
        ? mode === "encrypt"
          ? await toolCryptoEncrypt(input, password)
          : await toolCryptoDecrypt(input, password)
        : mode === "pack"
          ? await toolArchivePack(input)
          : await toolArchiveUnpack(input);
      setResult(next);
      toast(
        next.errors.length > 0
          ? t("处理了 {n} 个文件，{failed} 个失败", { n: next.files, failed: next.errors.length })
          : t("处理了 {n} 个文件", { n: next.files }),
        next.errors.length > 0 ? "warn" : "ok",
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
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("压缩与加密")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把文件打包成 ZIP、解压，或用密码加密后再发送。全部在本机完成。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("加密使用 Argon2id 派生密钥和 AES-256-GCM；密码不会保存，忘记后无法恢复。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。压缩和加密请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {MODES.map((item) => {
          const Icon = item.icon;
          const selected = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => switchMode(item.id)}
              className={[
                "focus-ring min-touch inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition",
                selected
                  ? "border-ember/30 bg-clay text-ember-dark"
                  : "border-line bg-card text-muted hover:text-ink",
              ].join(" ")}
            >
              <Icon className="size-3.5" strokeWidth={1.75} />
              {t(item.label)}
            </button>
          );
        })}
      </div>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!needsFile ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
              <FolderOpen className="size-3.5" strokeWidth={1.75} />
              {t("选择文件夹")}
            </Button>
          ) : null}
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
            <FileArchive className="size-3.5" strokeWidth={1.75} />
            {needsFile
              ? mode === "unpack"
                ? t("选择 ZIP 压缩包")
                : t("选择 .enc 文件")
              : t("选择单个文件")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
        </div>

        {isCrypto ? (
          <label className="mt-3 block max-w-sm text-[11px] text-muted">
            {t("密码")}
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
        ) : null}

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {mode === "unpack"
              ? t("解压会检查路径，跳过带 ../ 的条目；原压缩包不动。")
              : mode === "decrypt"
                ? t("选择本工具生成的 .enc 文件，输出去掉 .enc 后缀的原件。")
                : t("输出到新文件夹，原文件保持不变。解压和解密会跳过不安全路径。")}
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("处理结果")}</p>
            <p className="text-[12px] text-pine">
              {t("{n} 个文件 · {size}", { n: result.files, size: formatBytes(result.bytes) })}
            </p>
          </div>
          <p className="mt-3 break-all text-[11px] leading-5 text-muted">{result.output}</p>
          {result.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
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
          {isCrypto ? (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-soft">
              <KeyRound className="size-3" strokeWidth={1.75} />
              {t("密码错误会逐个文件提示，不会写入错误内容。")}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
