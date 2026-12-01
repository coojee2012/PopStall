import { useCallback, useEffect, useState } from "react";
import Aurora from "../bits/Aurora";
import { BrandReveal } from "../bits/BrandReveal";
import { t } from "../../i18n";
import { cn } from "../../lib/utils";

const SESSION_KEY = "popstall.boot.splash";

export function shouldShowOpeningSplash(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) !== "1";
  } catch {
    return true;
  }
}

function markSplashSeen() {
  try {
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    /* ignore private mode */
  }
}

/**
 * First-open ceremony: React Bits Aurora (warm light) + brand letter reveal.
 * Motion is capped to one background + one text effect per Vue/React Bits guidance.
 */
export function OpeningSplash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [canSkip, setCanSkip] = useState(false);

  const finish = useCallback(() => {
    if (leaving) {
      return;
    }
    setLeaving(true);
    markSplashSeen();
    window.setTimeout(() => onDone(), 420);
  }, [leaving, onDone]);

  useEffect(() => {
    const skipTimer = window.setTimeout(() => setCanSkip(true), 600);
    const auto = window.setTimeout(() => finish(), 2400);
    return () => {
      window.clearTimeout(skipTimer);
      window.clearTimeout(auto);
    };
  }, [finish]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish]);

  return (
    <div
      className={cn(
        "fixed inset-0 z-[80] flex flex-col overflow-hidden bg-paper text-ink transition-opacity duration-[420ms] ease-out",
        leaving ? "pointer-events-none opacity-0" : "opacity-100",
      )}
      role="dialog"
      aria-modal="true"
      aria-label={t("闪摊")}
      onClick={() => {
        if (canSkip) {
          finish();
        }
      }}
    >
      <div className="pointer-events-none absolute inset-0">
        <Aurora
          colorStops={["#f59e0b", "#c2410c", "#fbbf24"]}
          lightMode
          amplitude={1}
          blend={0.58}
          speed={0.75}
          height={0.62}
          glow={0.5}
          brightness={0.9}
          layers={2}
          scale={1.05}
          mouseInteraction
          intro
          opacity={1}
          className="h-full w-full"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-paper/10 via-transparent to-paper/85" />
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-6">
        <span className="splash-mark grid size-14 place-items-center rounded-2xl border border-line bg-card/80 text-[20px] font-semibold tracking-tight text-ember shadow-[0_16px_40px_rgba(180,83,9,0.18)] backdrop-blur-md">
          {t("摊")}
        </span>
        <h1 className="mt-6 font-serif text-[clamp(2.4rem,6vw,3.6rem)] font-medium tracking-tight text-ink">
          <BrandReveal text={t("闪摊")} delayMs={55} />
        </h1>
        <p className="splash-tagline mt-3 max-w-sm text-center text-[14px] leading-6 text-muted">
          {t("本地开摊，点对点串门")}
        </p>
      </div>

      <p className="relative z-10 pb-8 text-center text-[11px] tracking-wide text-soft">
        {canSkip ? t("点击任意处继续") : t("正在打开")}
      </p>
    </div>
  );
}
