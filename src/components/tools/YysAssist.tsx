import { listen } from "@tauri-apps/api/event";
import { CircleStop, Crosshair, LoaderCircle, MousePointerClick, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  inDesktopApp,
  toolYysClickerMousePosition,
  toolYysClickerStart,
  toolYysClickerStatus,
  toolYysClickerStop,
} from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { YysClickerConfig, YysClickerStatus, YysClickStep } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const DEFAULT_CONFIG: YysClickerConfig = {
  steps: [
    { point: [4381, 1020], waitSecs: 35, clicks: 1 },
    { point: [3747, 849], waitSecs: 5, clicks: 2 },
  ],
  loops: 1000,
  offset: 5,
  startDelaySecs: 10,
};

function pointText(point: [number, number]) {
  return `${point[0]}, ${point[1]}`;
}

export function YysAssist() {
  const platform = usePlatform();
  const canRun = platform === "desktop";
  const [config, setConfig] = useState<YysClickerConfig>(DEFAULT_CONFIG);
  const [pointTexts, setPointTexts] = useState<string[]>(DEFAULT_CONFIG.steps.map((s) => pointText(s.point)));
  const [status, setStatus] = useState<YysClickerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [captureCountdown, setCaptureCountdown] = useState<number | null>(null);
  const [captureTarget, setCaptureTarget] = useState<number | null>(null);

  useEffect(() => {
    if (!inDesktopApp()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<YysClickerStatus>("yys-clicker-state", (event) => {
      if (active) setStatus(event.payload);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    void toolYysClickerStatus()
      .then((s) => { if (active) setStatus(s); })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const update = <K extends keyof YysClickerConfig>(key: K, value: YysClickerConfig[K]) => {
    setConfig((current) => ({ ...current, [key]: value }));
  };

  const updateStep = (index: number, patch: Partial<YysClickStep>) => {
    setConfig((current) => ({
      ...current,
      steps: current.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)),
    }));
  };

  const addStep = () => {
    setConfig((current) => ({
      ...current,
      steps: [...current.steps, { point: [0, 0], waitSecs: 1, clicks: 1 }],
    }));
    setPointTexts((current) => [...current, "0, 0"]);
  };

  const removeStep = (index: number) => {
    setConfig((current) => {
      if (current.steps.length <= 1) return current;
      return { ...current, steps: current.steps.filter((_, i) => i !== index) };
    });
    setPointTexts((current) => (current.length <= 1 ? current : current.filter((_, i) => i !== index)));
  };

  const parsePair = (text: string): [number, number] | null => {
    const parts = text.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return [Math.round(x), Math.round(y)];
  };

  const start = async () => {
    const nextSteps: YysClickStep[] = [];
    for (let i = 0; i < config.steps.length; i += 1) {
      const parsed = parsePair(pointTexts[i] ?? "");
      if (!parsed) {
        setError(t("位置{n}坐标格式需要是：x, y", { n: i + 1 }));
        return;
      }
      nextSteps.push({ ...config.steps[i], point: parsed });
    }
    const nextConfig = { ...config, steps: nextSteps };
    setConfig(nextConfig);
    setPointTexts(nextSteps.map((s) => pointText(s.point)));
    setBusy(true);
    setError("");
    try {
      const next = await toolYysClickerStart(nextConfig);
      setStatus(next);
      toast(t("自动点击已启动"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    setError("");
    try {
      await toolYysClickerStop();
      setStatus((current) => current ? { ...current, running: false, phase: "idle", countdown: 0, message: t("已停止") } : current);
      toast(t("已发送停止信号"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const captureCursor = async (delaySec: number, targetIndex?: number) => {
    if (!inDesktopApp()) return;
    setError("");
    setCaptureTarget(typeof targetIndex === "number" ? targetIndex : null);
    if (delaySec > 0) {
      for (let left = delaySec; left > 0; left -= 1) {
        setCaptureCountdown(left);
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
      setCaptureCountdown(null);
    }
    try {
      const pos = await toolYysClickerMousePosition();
      setCursor(pos);
      if (typeof targetIndex === "number") {
        setPointTexts((current) => current.map((v, i) => (i === targetIndex ? pointText(pos) : v)));
        updateStep(targetIndex, { point: pos });
      }
      toast(t("已读取鼠标坐标：{x}, {y}", { x: pos[0], y: pos[1] }));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setCaptureTarget(null);
    }
  };

  const applyCursorToStep = (index: number) => {
    if (!cursor) return;
    setPointTexts((current) => current.map((v, i) => (i === index ? pointText(cursor) : v)));
    updateStep(index, { point: cursor });
  };

  const running = status?.running ?? false;
  const fieldClass = "focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink";

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("自动点击辅助")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("循环点击两个屏幕坐标，用来代替重复的手动点击。运行时请保持目标窗口位置不变。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("支持 macOS / Windows 桌面端。macOS 需要辅助功能/鼠标控制权限；Windows 可能需要以管理员权限运行才能控制高权限窗口。点击会临时移动鼠标并在点击后移回原位置。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这个工具只能在桌面版闪摊应用里使用。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("点击配置")}</p>

        <div className="mt-3 rounded-xl border border-line bg-sidebar/40 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="quiet" size="sm" disabled={!canRun || captureCountdown !== null} onClick={() => void captureCursor(0)}>
              <Crosshair className="size-3.5" />
              {t("读取当前坐标")}
            </Button>
            <span className="text-[11px] text-muted">
              {cursor ? t("当前坐标：{x}, {y}", { x: cursor[0], y: cursor[1] }) : t("可读取当前坐标，再填入任意位置；也可对某个位置使用“3秒后读取”。")}
            </span>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {config.steps.map((step, index) => (
            <div key={index} className="rounded-xl border border-line bg-sidebar/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-medium text-ink">{t("位置{n}", { n: index + 1 })}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="quiet"
                    size="sm"
                    disabled={!canRun || captureCountdown !== null || busy || running}
                    onClick={() => void captureCursor(3, index)}
                  >
                    <Crosshair className="size-3.5" />
                    {captureCountdown !== null && captureTarget === index ? t("{n} 秒后读取…", { n: captureCountdown }) : t("3秒后读取到这里")}
                  </Button>
                  <Button type="button" variant="quiet" size="sm" disabled={!cursor || busy || running} onClick={() => applyCursorToStep(index)}>
                    {t("填入当前坐标")}
                  </Button>
                  <Button type="button" variant="quiet" size="sm" disabled={busy || running || config.steps.length <= 1} onClick={() => removeStep(index)}>
                    {t("- 位置")}
                  </Button>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="block text-[12px] text-muted">
                  {t("坐标（x, y）")}
                  <input
                    className={fieldClass}
                    value={pointTexts[index] ?? pointText(step.point)}
                    disabled={busy || running}
                    onChange={(e) => {
                      const value = e.target.value;
                      setPointTexts((current) => current.map((v, i) => (i === index ? value : v)));
                      const pair = parsePair(value);
                      if (pair) updateStep(index, { point: pair });
                    }}
                    placeholder="100, 200"
                  />
                </label>
                <label className="block text-[12px] text-muted">
                  {t("点击后等待（秒）")}
                  <input
                    type="number"
                    min={0}
                    max={3600}
                    className={fieldClass}
                    value={step.waitSecs}
                    disabled={busy || running}
                    onChange={(e) => updateStep(index, { waitSecs: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </label>
                <label className="block text-[12px] text-muted">
                  {t("每次点击次数")}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className={fieldClass}
                    value={step.clicks}
                    disabled={busy || running}
                    onChange={(e) => updateStep(index, { clicks: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="quiet" size="sm" disabled={busy || running || config.steps.length >= 20} onClick={addStep}>
            {t("+ 位置")}
          </Button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="block text-[12px] text-muted">
            {t("循环次数")}
            <input
              type="number"
              min={1}
              max={200000}
              className={fieldClass}
              value={config.loops}
              disabled={busy || running}
              onChange={(e) => update("loops", Math.max(1, Number(e.target.value) || 1))}
            />
          </label>
          <label className="block text-[12px] text-muted">
            {t("随机偏移（像素）")}
            <input
              type="number"
              min={0}
              max={200}
              className={fieldClass}
              value={config.offset}
              disabled={busy || running}
              onChange={(e) => update("offset", Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <label className="block text-[12px] text-muted">
            {t("启动延迟（秒）")}
            <input
              type="number"
              min={0}
              max={60}
              className={fieldClass}
              value={config.startDelaySecs}
              disabled={busy || running}
              onChange={(e) => update("startDelaySecs", Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {!running ? (
            <Button type="button" disabled={busy || !canRun} onClick={() => void start()}>
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
              {t("开始")}
            </Button>
          ) : (
            <Button type="button" variant="quiet" disabled={busy || !canRun} onClick={() => void stop()}>
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CircleStop className="size-3.5" />}
              {t("停止")}
            </Button>
          )}
          <span className="text-[11px] text-soft">
            {t("流程：按位置列表顺序点击，每个位置可设置点击次数和等待时间；整组循环执行。")}
          </span>
        </div>
        {error ? <p className="mt-3 text-[12px] text-ember-dark">{localizeBackendText(error)}</p> : null}
      </section>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("运行状态")}</p>
        <div className="mt-3 flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sidebar text-ember">
            <MousePointerClick className="size-4" strokeWidth={1.7} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] text-ink">
              {status?.message ? localizeBackendText(status.message) : t("未运行")}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-muted">
              {running
                ? t("进度：{cur}/{total} · 阶段：{phase}{countdown}", {
                    cur: status?.currentLoop ?? 0,
                    total: status?.totalLoops ?? config.loops,
                    phase: status?.phase ?? "-",
                    countdown: status?.countdown ? ` · ${t("倒计时")} ${status.countdown}s` : "",
                  })
                : t("停止后可调整坐标和时间再启动。")}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
