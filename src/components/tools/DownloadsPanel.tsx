import { useEffect } from "react";
import { ArrowDownToLine, FolderOpen, Pause, Play, Trash2, X, RotateCcw, FileDown } from "lucide-react";
import { t } from "../../i18n";
import { useDownloadsStore } from "../../stores/downloads";
import type { DownloadRecord } from "../../types/ipc";
import { cn } from "../../lib/utils";

function fmtBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtSpeed(bps: number): string {
  if (!bps || bps <= 0) return "";
  return `${fmtBytes(bps)}/s`;
}

function statusLabel(s: DownloadRecord["status"]): string {
  switch (s) {
    case "queued": return t("排队中");
    case "running": return t("下载中");
    case "paused": return t("已暂停");
    case "waiting_stall": return t("等待摊位重新打开");
    case "failed": return t("失败");
    case "completed": return t("已完成");
    case "canceled": return t("已取消");
    default: return s;
  }
}

function statusTone(s: DownloadRecord["status"]): string {
  switch (s) {
    case "running": return "text-ember";
    case "completed": return "text-pine";
    case "failed": return "text-ember-dark";
    case "waiting_stall": return "text-amber-700";
    default: return "text-muted";
  }
}

export function DownloadsPanel() {
  const items = useDownloadsStore((s) => s.items);
  const ready = useDownloadsStore((s) => s.ready);
  const startListening = useDownloadsStore((s) => s.startListening);
  const refresh = useDownloadsStore((s) => s.refresh);
  const pause = useDownloadsStore((s) => s.pause);
  const resume = useDownloadsStore((s) => s.resume);
  const cancel = useDownloadsStore((s) => s.cancel);
  const remove = useDownloadsStore((s) => s.remove);
  const clearFinished = useDownloadsStore((s) => s.clearFinished);
  const openFile = useDownloadsStore((s) => s.openFile);
  const revealFile = useDownloadsStore((s) => s.revealFile);

  useEffect(() => {
    void startListening();
    void refresh();
  }, [startListening, refresh]);

  const active = items.filter((it) => it.status === "running" || it.status === "queued" || it.status === "waiting_stall" || it.status === "paused");
  const done = items.filter((it) => it.status === "completed" || it.status === "failed" || it.status === "canceled");

  return (
    <section className="plaza-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-contain px-4 py-4 sm:px-6 sm:py-5">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-8">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-ember">
              <ArrowDownToLine className="size-4" strokeWidth={1.6} />
              <span className="text-[11px] font-medium tracking-wide">{t("文件传输")}</span>
            </div>
            <h2 className="mt-2 font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">{t("下载")}</h2>
            <p className="mt-2 text-[13px] leading-6 text-muted">{t("查看下载进度、速度，摊位重新打开后可继续未完成的下载。")}</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void refresh()} className="focus-ring min-touch rounded-full border border-line bg-card px-3 text-[12px] text-muted hover:text-ink">
              {t("刷新")}
            </button>
            {done.length > 0 ? (
              <button type="button" onClick={() => void clearFinished()} className="focus-ring min-touch rounded-full border border-line bg-card px-3 text-[12px] text-muted hover:text-ink">
                {t("清理已结束")}
              </button>
            ) : null}
          </div>
        </div>

        {!ready ? <p className="text-[13px] text-muted">{t("正在读取下载记录…")}</p> : null}
        {ready && items.length === 0 ? (
          <div className="rounded-2xl border border-line bg-card px-5 py-10 text-center">
            <FileDown className="mx-auto size-8 text-soft" strokeWidth={1.5} />
            <p className="mt-3 text-[13px] text-muted">{t("还没有下载任务。")}</p>
            <p className="mt-1 text-[12px] text-soft">{t("在摊位里点“下载”后，会在这里显示进度。")}</p>
            <p className="mt-3 text-[11px] leading-5 text-soft">{t("如果点了下载但没有出现，请确认系统保存对话框里已选择位置并点了“保存”；取消保存不会创建任务。")}</p>
          </div>
        ) : null}

        {active.length > 0 ? (
          <section className="space-y-2">
            <p className="text-[12px] font-medium text-muted">{t("进行中")} · {active.length}</p>
            {active.map((it) => <Row key={it.id} item={it} onPause={pause} onResume={resume} onCancel={cancel} onRemove={remove} onOpen={openFile} onReveal={revealFile} />)}
          </section>
        ) : null}

        {done.length > 0 ? (
          <section className="space-y-2">
            <p className="text-[12px] font-medium text-muted">{t("已结束")} · {done.length}</p>
            {done.map((it) => <Row key={it.id} item={it} onPause={pause} onResume={resume} onCancel={cancel} onRemove={remove} onOpen={openFile} onReveal={revealFile} />)}
          </section>
        ) : null}
      </div>
    </section>
  );
}

function Row({ item: it, onPause, onResume, onCancel, onRemove, onOpen, onReveal }: {
  item: DownloadRecord;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onRemove: (id: string, deleteFile?: boolean) => Promise<void>;
  onOpen: (path: string) => Promise<void>;
  onReveal: (path: string) => Promise<void>;
}) {
  const pct = it.totalBytes && it.totalBytes > 0 ? Math.min(100, (it.downloadedBytes / it.totalBytes) * 100) : null;
  const running = it.status === "running";
  const canPause = running || it.status === "queued";
  const canResume = it.status === "paused" || it.status === "failed" || it.status === "waiting_stall";
  const canCancel = running || it.status === "queued" || it.status === "paused" || it.status === "waiting_stall";
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-sidebar text-muted">
          <ArrowDownToLine className="size-4" strokeWidth={1.7} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-ink" title={it.fileName}>{it.fileName}</p>
              <p className="mt-0.5 truncate text-[11px] text-soft" title={it.stallTitle || it.endpointId}>
                {it.stallTitle ? `${t("来自")} ${it.stallTitle}` : t("来自摊位")}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canPause ? <IconBtn label={t("暂停")} onClick={() => void onPause(it.id)}><Pause className="size-4" /></IconBtn> : null}
              {canResume ? <IconBtn label={t("继续")} onClick={() => void onResume(it.id)}><Play className="size-4" /></IconBtn> : null}
              {canCancel ? <IconBtn label={t("取消")} onClick={() => void onCancel(it.id)}><X className="size-4" /></IconBtn> : null}
              {it.status === "completed" ? <IconBtn label={t("打开文件")} onClick={() => void onOpen(it.savePath)}><FolderOpen className="size-4" /></IconBtn> : null}
              {it.status === "completed" ? <IconBtn label={t("定位文件")} onClick={() => void onReveal(it.savePath)}><ArrowDownToLine className="size-4" /></IconBtn> : null}
              {it.status === "failed" ? <IconBtn label={t("重试")} onClick={() => void onResume(it.id)}><RotateCcw className="size-4" /></IconBtn> : null}
              <IconBtn label={t("移除记录")} onClick={() => void onRemove(it.id, false)}><Trash2 className="size-4" /></IconBtn>
            </div>
          </div>

          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sidebar">
            <div className={cn("h-full rounded-full transition-[width]", it.status === "failed" ? "bg-ember-dark/60" : it.status === "completed" ? "bg-pine" : "bg-ember")}
              style={{ width: `${pct ?? (it.status === "completed" ? 100 : it.status === "running" ? 5 : 0)}%` }} />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
            <span className={cn("font-medium", statusTone(it.status))}>{statusLabel(it.status)}</span>
            <span>{fmtBytes(it.downloadedBytes)}{it.totalBytes ? ` / ${fmtBytes(it.totalBytes)}` : ""}</span>
            {running && it.speedBps > 0 ? <span>{fmtSpeed(it.speedBps)}</span> : null}
            {it.supportsRange ? <span className="text-soft">{t("支持断点续传")}</span> : null}
            {it.error ? <span className="text-ember-dark">{it.error}</span> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="focus-ring grid size-8 place-items-center rounded-full text-muted hover:bg-sidebar hover:text-ink">
      {children}
    </button>
  );
}
