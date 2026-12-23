import { localizeBackendText, t } from "../../i18n";
import { ClipboardPaste, DoorOpen, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useSession } from "../../stores/session";
import { StatusDot } from "../common/StatusDot";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Textarea } from "../ui/textarea";
import { toast } from "../ui/toast";

function normalizeShareCode(value: string): string {
  return value.trim().replace(/^["'`]+|["'`]+$/g, "");
}

function diagnoseOpenError(message: string | null): string[] {
  if (!message) return [];
  const hints: string[] = [];
  if (/无法解析|parse/i.test(message)) {
    hints.push(t("确认复制的是完整分享码（通常以 endpoint 开头），不要漏掉前后字符。"));
  }
  if (/超时|timeout/i.test(message)) {
    hints.push(t("请确认对方摊位还在营业、网络在线；跨网首次连接可能需要多等一会儿。"));
  }
  if (/密码|password|unauthorized|forbidden/i.test(message)) {
    hints.push(t("如果这间摊设置了密码，请填写正确密码后再试。"));
  }
  if (/连接失败|connect|dial|relay/i.test(message)) {
    hints.push(t("可稍后重试；若一直失败，尝试让对方刷新分享码或检查互助/中继网络。"));
  }
  if (hints.length === 0) {
    hints.push(t("请检查分享码是否完整，并确认对方仍在线。"));
  }
  return hints.slice(0, 2);
}

export function GuestPanel({ embedded = false, onOpened }: { embedded?: boolean; onOpened?: () => void }) {
  const busy = useSession((state) => state.guestBusy);
  const openGuest = useSession((state) => state.openGuest);
  const [shareCode, setShareCode] = useState("");
  const [password, setPassword] = useState("");
  const [rejected, setRejected] = useState<string | null>(null);

  const normalizedCode = useMemo(() => normalizeShareCode(shareCode), [shareCode]);
  const looksLikeTicket = normalizedCode.length === 0 || normalizedCode.toLowerCase().startsWith("endpoint");

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const next = normalizeShareCode(text);
      if (!next) {
        toast(t("剪贴板里没有可用的分享码"), "warn");
        return;
      }
      setShareCode(next);
      setRejected(null);
      toast(t("已从剪贴板粘贴"));
    } catch {
      toast(t("无法读取剪贴板，请手动粘贴"), "warn");
    }
  };

  const submit = () => {
    const code = normalizeShareCode(shareCode);
    setShareCode(code);
    setRejected(null);
    if (!code) {
      setRejected(t("先粘贴对方的分享码"));
      return;
    }
    if (!code.toLowerCase().startsWith("endpoint")) {
      setRejected(t("这不像完整的分享码。分享码通常以 endpoint 开头。"));
      return;
    }
    void openGuest(code, password).then((opened) => {
      if (!opened) {
        setRejected(useSession.getState().error);
        return;
      }
      onOpened?.();
    });
  };

  const hints = diagnoseOpenError(rejected);

  const body = (
    <>
      {embedded ? null : (
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-serif text-2xl">{t("串门")}</p>
            <p className="mt-1 text-sm leading-6 text-muted">{t("粘贴分享码。摊位在这一页里打开，不会跳到系统浏览器。")}</p>
          </div>
          <DoorOpen className="mt-1 size-5 text-ember" />
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] text-muted">{t("分享码")}</p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void pasteFromClipboard()}
              className="focus-ring inline-flex min-touch items-center gap-1 rounded-full border border-line bg-card px-2.5 text-[11px] text-muted hover:text-ink"
            >
              <ClipboardPaste className="size-3.5" />
              {t("粘贴")}
            </button>
            {shareCode ? (
              <button
                type="button"
                onClick={() => { setShareCode(""); setRejected(null); }}
                className="focus-ring inline-flex min-touch items-center gap-1 rounded-full border border-line bg-card px-2.5 text-[11px] text-muted hover:text-ink"
              >
                <X className="size-3.5" />
                {t("清空")}
              </button>
            ) : null}
          </div>
        </div>
        <Textarea
          value={shareCode}
          placeholder={t("endpoint 开头的分享码")}
          onChange={(event) => {
            setShareCode(event.target.value);
            if (rejected) setRejected(null);
          }}
          spellCheck={false}
          autoFocus={embedded}
        />
        {!looksLikeTicket ? (
          <p className="text-[12px] leading-5 text-ember-dark">{t("这不像完整的分享码。分享码通常以 endpoint 开头。")}</p>
        ) : null}
      </div>

      <input
        type="password"
        value={password}
        autoComplete="off"
        maxLength={48}
        placeholder={t("这间摊如果写了密码")}
        onChange={(event) => setPassword(event.target.value)}
        className="focus-ring min-touch w-full rounded-full border border-line bg-paper px-4 py-2 text-base outline-none focus:border-ember sm:text-sm"
      />
      {rejected ? (
        <div className="rounded-xl border border-ember/20 bg-clay/60 px-3 py-2">
          <p className="text-sm leading-6 text-ember-dark">{localizeBackendText(rejected)}</p>
          {hints.length > 0 ? (
            <ul className="mt-1 space-y-1 text-[12px] leading-5 text-muted">
              {hints.map((hint) => <li key={hint}>• {hint}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button onClick={submit} disabled={busy || !normalizedCode}>
          {busy ? t("正在打开") : t("打开摊位")}
        </Button>
      </div>

      <StatusDot tone={busy ? "busy" : "idle"} label={busy ? t("正在接入摊位") : t("贴上分享码就能打开")} />
      <p className="text-[11px] leading-5 text-soft">{t("提示：对方需要保持摊位在线；分享码是点对点连接凭证，不是公开网址。")}</p>
    </>
  );

  if (embedded) {
    return <div className="mt-5 flex flex-col gap-4">{body}</div>;
  }

  return <Card className="flex flex-col gap-5">{body}</Card>;
}
