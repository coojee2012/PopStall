import { localizeBackendText, t } from "../../i18n";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePlatform } from "../../lib/platform";
import { usePlazaStore } from "../../stores/plaza";
import { useSession } from "../../stores/session";
import { useTalkStore } from "../../stores/talk";
import type { PlazaStall, TalkLine } from "../../types/ipc";
import { Button } from "../ui/button";
import { cn } from "../../lib/utils";

const NICK_KEY = "popstall.nick.v1";
const NAME_LIMIT = 12;

const samples: TalkLine[] = [
  { id: "1", senderId: "preview-south", name: "阿宁", text: "夜里的爵士，有人在听吗？", mine: false },
  { id: "2", senderId: "preview-book", name: "小林", text: "在。雨声那首也可以。", mine: false },
  { id: "3", senderId: "me", name: "南窗", text: "我把唱机对着窗。", mine: true },
];

const washes = ["bg-clay text-ember-dark", "bg-moss text-pine", "bg-[#efe6d6] text-ink", "bg-[#f3e4ea] text-[#7a4458]", "bg-[#e6eef2] text-[#3d5c6e]"];

export function TalkRoom() {
  const platform = usePlatform();
  const desktop = platform !== "browser";
  const live = useTalkStore((state) => state.lines);
  const problem = useTalkStore((state) => state.problem);
  const send = useTalkStore((state) => state.send);
  const stalls = usePlazaStore((state) => state.stalls);
  const openDiscovered = useSession((state) => state.openDiscovered);
  const busy = useSession((state) => state.guestBusy);
  const [nick, setNick] = useState(loadNick);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [ask, setAsk] = useState<PlazaStall | null>(null);
  const [pass, setPass] = useState("");
  const [passError, setPassError] = useState<string | null>(null);
  const composing = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lines = desktop || !import.meta.env.DEV
    ? live
    : samples.map((line) => ({
        ...line,
        name: localizeBackendText(line.name),
        text: localizeBackendText(line.text),
      }));
  const stallById = useMemo(() => new Map(stalls.map((stall) => [stall.endpointId, stall])), [stalls]);
  const spokenNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const line of lines) {
      if (line.name) {
        names.set(line.senderId, line.name);
      }
    }
    return names;
  }, [lines]);

  useEffect(() => {
    const node = scroller.current;
    if (!node || !stick.current) {
      return;
    }
    node.scrollTop = node.scrollHeight;
  }, [lines]);

  useEffect(() => {
    if (!ask) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAsk(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ask]);

  function rememberNick(value: string) {
    const next = clipName(value);
    setNick(next);
    try {
      localStorage.setItem(NICK_KEY, next);
    } catch {
      // The name still goes out with the next sentence.
    }
    return next;
  }

  async function submit() {
    const text = draft.trim();
    if (!text || sending || !desktop) {
      return;
    }
    setSending(true);
    const ok = await send(text, nick);
    setSending(false);
    if (ok) {
      setDraft("");
    }
  }

  function enterStall(stall: PlazaStall) {
    if (stall.locked) {
      setAsk(stall);
      setPass("");
      setPassError(null);
      return;
    }
    void openDiscovered(stall.endpointId, stall.title, { label: stall.label, blurb: stall.blurb });
  }

  return (
    <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-paper">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(720px_180px_at_12%_-20%,rgba(180,83,9,0.12),transparent_60%)]"
      />
      <header className="relative z-[1] flex shrink-0 flex-col gap-3 px-4 pt-4 pb-3 sm:flex-row sm:items-start sm:justify-between sm:px-6 sm:pt-5">
        <div>
          <h2 className="font-serif text-2xl font-medium tracking-tight sm:text-3xl">{t("夜谈")}</h2>
          <p className="mt-1 max-w-xl text-sm leading-6 text-muted">{t("用你自己的名字说话。对方还开着摊的话，名字底下有一扇门。")}</p>
        </div>
        <NameSeat nick={nick} onSave={rememberNick} />
      </header>
      <div
        ref={scroller}
        onScroll={(event) => {
          const node = event.currentTarget;
          stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
        }}
        className="plaza-scroll relative z-[1] flex min-h-0 flex-1 flex-col overflow-y-auto px-4 sm:px-6"
      >
        {lines.length === 0 ? (
          <div className="talk-empty-in grid flex-1 place-items-center text-center">
            <div className="rounded-3xl border border-line bg-card/80 px-8 py-8 shadow-[0_16px_40px_rgba(28,25,23,0.04)] backdrop-blur-sm">
              <p className="font-serif text-2xl">{nick ? t("还没有人说话") : t("先起个名字")}</p>
              <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
                {nick ? t("说一句，在线的人就能接着看见。") : t("名字会跟着你的话走。摊名不再当作称呼。")}
              </p>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-end gap-3 py-4">
            {lines.map((line, index) => {
              const previous = lines[index - 1];
              const showName = !previous || previous.senderId !== line.senderId || previous.mine !== line.mine;
              const spoken = line.mine ? nick || spokenNames.get(line.senderId) || "" : spokenNames.get(line.senderId) || line.name;
              const label = spoken || (line.mine ? t("我") : shortId(line.senderId));
              const stall = line.mine ? undefined : (stallById.get(line.senderId) ?? previewStall(line.senderId, platform === "browser"));
              const recent = index >= lines.length - 8;
              return (
                <article
                  key={line.id}
                  className={cn(
                    "flex gap-2",
                    line.mine ? "justify-end" : "justify-start",
                    recent && "talk-line-in",
                  )}
                  style={recent ? { animationDelay: `${Math.min(7, lines.length - 1 - index) * 28}ms` } : undefined}
                >
                  {line.mine ? null : showName ? <Face name={label} seed={line.senderId} /> : <span className="size-8 shrink-0" />}
                  <div className={cn("max-w-[84%] sm:max-w-[78%]", line.mine && "text-right")}>
                    {showName ? (
                      <p className={cn("mb-1 flex items-center gap-2 px-1 text-xs text-muted", line.mine && "justify-end")}>
                        <span>{label}</span>
                        {stall ? (
                          <button
                            type="button"
                            className="focus-ring min-touch -my-2 inline-flex items-center rounded-lg px-1 text-pine hover:underline"
                            onClick={() => enterStall(stall)}
                          >
                            {t("在摆 {title}", { title: localizeBackendText(stall.title) })}
                          </button>
                        ) : null}
                      </p>
                    ) : null}
                    <p
                      className={cn(
                        "inline-block rounded-[1.25rem] px-3.5 py-2 text-left text-sm leading-6 shadow-[0_1px_2px_rgba(28,25,23,0.04)]",
                        line.mine
                          ? "rounded-br-md bg-ink text-paper"
                          : "rounded-bl-md border border-line bg-card",
                      )}
                    >
                      {line.text}
                    </p>
                  </div>
                  {line.mine ? (showName ? <Face name={label} seed="me" /> : <span className="size-8 shrink-0" />) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>
      <form
        className="relative z-[1] shrink-0 border-t border-line bg-card/90 px-4 py-3 backdrop-blur-md sm:px-6 sm:py-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2 rounded-full border border-line bg-sidebar/80 p-1.5 shadow-[0_8px_24px_rgba(28,25,23,0.05)]">
          <input
            value={draft}
            maxLength={200}
            disabled={!desktop || sending}
            placeholder={desktop ? (nick ? t("以{nick}的身份说一句", { nick }) : t("说一句")) : t("在闪摊窗口里才能说话")}
            aria-label={t("说一句")}
            onChange={(event) => setDraft(Array.from(event.target.value).slice(0, 200).join(""))}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !composing.current) {
                event.preventDefault();
                void submit();
              }
            }}
            className="focus-ring min-touch min-w-0 flex-1 rounded-full border-0 bg-transparent px-3 text-base outline-none sm:text-sm disabled:opacity-60"
          />
          <Button type="submit" disabled={!desktop || sending || draft.trim().length === 0} className="shrink-0">
            {sending ? t("送出") : t("发送")}
          </Button>
        </div>
        {problem ? <p className="mx-auto mt-2 w-full max-w-2xl text-xs text-ember-dark">{localizeBackendText(problem)}</p> : null}
      </form>
      {ask ? (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-ink/30 backdrop-blur-[2px] sm:items-start sm:pt-[14vh]"
          onClick={() => setAsk(null)}
        >
          <div className="w-full max-w-md p-3 safe-bottom sm:p-0" onClick={(event) => event.stopPropagation()}>
            <form
              className="surface-raised max-h-[85dvh] w-full overflow-y-auto px-5 py-5 sm:px-6 sm:py-6"
              onSubmit={(event) => {
                event.preventDefault();
                const stall = ask;
                const password = pass.trim();
                if (!password) {
                  setPassError("先写密码");
                  return;
                }
                void openDiscovered(stall.endpointId, stall.title, {
                  label: stall.label,
                  blurb: stall.blurb,
                  password,
                }).then((opened) => {
                  if (opened) {
                    setAsk(null);
                    return;
                  }
                  setPassError(useSession.getState().error ?? "密码不对");
                });
              }}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-serif text-xl sm:text-2xl">{t("进入{title}", { title: localizeBackendText(ask.title) })}</h2>
                  <p className="mt-2 text-sm leading-6 text-muted">{t("这间摊要密码。名字还是刚才说话的那个人。")}</p>
                </div>
                <button
                  type="button"
                  aria-label={t("关闭")}
                  onClick={() => setAsk(null)}
                  className="focus-ring min-touch grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sidebar"
                >
                  <X className="size-4" />
                </button>
              </div>
              <input
                type="password"
                value={pass}
                autoFocus
                autoComplete="off"
                maxLength={48}
                onChange={(event) => setPass(event.target.value)}
                className="focus-ring min-touch mt-4 w-full rounded-2xl border border-line bg-paper px-4 text-base sm:text-sm"
              />
              {passError ? <p className="mt-3 text-sm text-ember-dark">{localizeBackendText(passError)}</p> : null}
              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row">
                <Button variant="quiet" type="button" onClick={() => setAsk(null)}>
                  {t("取消")}
                </Button>
                <Button type="submit" disabled={busy || pass.trim().length === 0} className="flex-1 sm:flex-none">
                  {busy ? t("正在确认") : t("进去")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function NameSeat({ nick, onSave }: { nick: string; onSave: (value: string) => string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(nick);
  const composing = useRef(false);

  useEffect(() => {
    if (!editing) {
      setDraft(nick);
    }
  }, [editing, nick]);

  function commit() {
    onSave(draft);
    setEditing(false);
  }

  if (editing) {
    return (
      <form
        className="flex w-full shrink-0 items-center gap-2 sm:w-auto"
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <input
          value={draft}
          autoFocus
          maxLength={NAME_LIMIT}
          aria-label={t("你的名字")}
          placeholder={t("怎么称呼你")}
          onChange={(event) => setDraft(Array.from(event.target.value).slice(0, NAME_LIMIT).join(""))}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDraft(nick);
              setEditing(false);
            }
            if (event.key === "Enter" && !composing.current) {
              event.preventDefault();
              commit();
            }
          }}
          className="focus-ring min-touch w-full rounded-full border border-line bg-card px-4 text-base sm:w-36 sm:text-sm"
        />
        <Button type="submit" className="px-3 py-1.5">
          {t("用这个")}
        </Button>
      </form>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="focus-ring min-touch flex shrink-0 items-center gap-2 rounded-full border border-line bg-card px-2 py-1 text-left disabled:opacity-60"
    >
      <Face name={nick || t("名")} seed={nick || "seat"} />
      <span>
        <span className="block text-sm">{nick || t("起个名字")}</span>
        <span className="block text-[11px] text-muted">{nick ? t("改名字") : t("最多 12 个字")}</span>
      </span>
    </button>
  );
}

function Face({ name, seed }: { name: string; seed: string }) {
  const letter = Array.from(name)[0] || t("谈");
  let hash = 0;
  for (const char of seed) {
    hash = (hash + char.charCodeAt(0)) % washes.length;
  }
  return <span className={cn("grid size-8 shrink-0 place-items-center rounded-full font-serif text-sm", washes[hash])}>{letter}</span>;
}

function previewStall(senderId: string, browserPreview: boolean): PlazaStall | undefined {
  if (!browserPreview || !import.meta.env.DEV || senderId !== "preview-south") {
    return undefined;
  }
  return { endpointId: senderId, title: t("南窗唱片"), label: t("音乐展厅"), blurb: "", locked: false };
}

function loadNick() {
  try {
    return clipName(localStorage.getItem(NICK_KEY) ?? "");
  } catch {
    return "";
  }
}

function clipName(value: string) {
  return Array.from(value.trim()).slice(0, NAME_LIMIT).join("");
}

function shortId(id: string) {
  if (id.length <= 10) {
    return id;
  }
  return `${id.slice(0, 4)}…${id.slice(-4)}`;
}
