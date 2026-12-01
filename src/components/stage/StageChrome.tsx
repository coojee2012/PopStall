import { localizeBackendText, t } from "../../i18n";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { kindMeta, stallKind } from "../../lib/plaza";
import { cn } from "../../lib/utils";
import type { StageInfo } from "../../types/ipc";
import { RouteBanner } from "../studio/RouteBanner";
import { StatusCapsule } from "../studio/StatusCapsule";

/**
 * Fixed top chrome above the native child webview.
 * Keep height stable — StageView measures this for place_stage.
 */
export function StageChrome({
  stage,
  busy,
  onBack,
  chromeRef,
  extra,
}: {
  stage: StageInfo;
  busy: boolean;
  onBack: () => void;
  chromeRef?: Ref<HTMLDivElement>;
  extra?: ReactNode;
}) {
  const kind = stallKind(stage.label || "");
  const meta = kindMeta(kind);
  const Icon = meta.Icon;
  const isSite = kind === "site" || kind === "app";

  return (
    <div ref={chromeRef} className="relative z-50 shrink-0 border-b border-line bg-card/95 backdrop-blur-md">
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-px",
          kind === "music" || kind === "video"
            ? "bg-gradient-to-r from-transparent via-ember/50 to-transparent"
            : kind === "novel" || kind === "document"
              ? "bg-gradient-to-r from-transparent via-ink/20 to-transparent"
              : "bg-gradient-to-r from-transparent via-pine/35 to-transparent",
        )}
      />
      <header className="flex h-14 items-center gap-2 px-3 sm:h-12 sm:gap-3 sm:px-4">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="focus-ring min-touch inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-sidebar px-2.5 py-1.5 text-[12px] font-medium text-ink transition hover:bg-paper disabled:opacity-50"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.75} />
          {t("返回广场")}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-[14px] font-semibold tracking-tight">{localizeBackendText(stage.title)}</p>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
                meta.chip,
              )}
            >
              <Icon className="size-3" strokeWidth={1.75} />
              {meta.label}
            </span>
          </div>
          <p className="truncate text-[11px] text-muted">
            {stage.kind === "guest" ? t("串门中 · 本地直连") : t("本机预览")}
            {stage.label ? ` · ${localizeBackendText(stage.label)}` : ""}
          </p>
        </div>
        {isSite ? (
          <span
            className="hidden max-w-[14rem] items-center gap-1 truncate text-[11px] text-soft xl:inline-flex 2xl:max-w-none"
            title={t("系统 WebView 沙箱：同源 API/WS 可走代理；无浏览器扩展，外链窗口已拦截")}
          >
            <ExternalLink className="size-3 shrink-0" strokeWidth={1.75} />
            {t("WebView 沙箱 · 同源可访问")}
          </span>
        ) : null}
        {extra}
        <StatusCapsule />
      </header>
      <RouteBanner />
    </div>
  );
}
