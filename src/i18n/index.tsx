import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { EN } from "./dictionary";

export type Locale = "zh" | "en";
export type LocaleMode = "auto" | "zh" | "en";

const STORAGE_KEY = "popstall.locale.v1";

function detectLocale(): Locale {
  try {
    const languages = Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
    for (const value of languages) {
      const code = value.toLowerCase();
      if (code.startsWith("zh")) return "zh";
      if (code.startsWith("en")) return "en";
    }
  } catch {
    return "zh";
  }
  return "en";
}

function readMode(): LocaleMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "auto" || value === "zh" || value === "en") return value;
  } catch {
    return "auto";
  }
  return "auto";
}

let currentMode: LocaleMode = readMode();
let currentLocale: Locale = currentMode === "auto" ? detectLocale() : currentMode;
const listeners = new Set<() => void>();

function effectiveLocale(mode: LocaleMode): Locale {
  return mode === "auto" ? detectLocale() : mode;
}

export function setLocaleMode(mode: LocaleMode): void {
  currentMode = mode;
  currentLocale = effectiveLocale(mode);
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Locale override still applies for this session when storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export function getLocale(): Locale {
  return currentLocale;
}

export function localizeMessage(message: string, locale: Locale = currentLocale): string {
  return locale === "en" ? EN[message] ?? message : message;
}

function fill(template: string, vars?: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars?.[key];
    return value === undefined ? match : String(value);
  });
}

type BackendPattern = { pattern: RegExp; template: string };

const BACKEND_PATTERNS: BackendPattern[] = [
  { pattern: /^已固定 UDP (?<port>\d+)，且已看到公网地址，适合当互助中继。$/, template: "已固定 UDP {port}，且已看到公网地址，适合当互助中继。" },
  { pattern: /^已固定 UDP (?<port>\d+)（按端口转发可开）。若广播里还没有公网 IP，等几秒或确认路由器已转发到本机。$/, template: "已固定 UDP {port}（按端口转发可开）。若广播里还没有公网 IP，等几秒或确认路由器已转发到本机。" },
  { pattern: /^当前随机监听 UDP (?<ports>.+)。若路由器做了固定端口转发，请在上方填写同一端口后重启闪摊。$/, template: "当前随机监听 UDP {ports}。若路由器做了固定端口转发，请在上方填写同一端口后重启闪摊。" },
  { pattern: /^已按固定端口 UDP (?<want>\d+) 监听，请确认路由器把 UDP (?<again>\d+) 转到本机。$/, template: "已按固定端口 UDP {want} 监听，请确认路由器把 UDP {again} 转到本机。" },
  { pattern: /^已保存端口 (?<want>\d+)，但当前进程仍在监听 (?<ports>.+)。请完全退出闪摊再打开。$/, template: "已保存端口 {want}，但当前进程仍在监听 {ports}。请完全退出闪摊再打开。" },
  { pattern: /^端口 (?<want>\d+) 已保存，但当前还在监听 (?<ports>.+)。请完全退出闪摊再打开，才会按路由器转发的端口监听。$/, template: "端口 {want} 已保存，但当前还在监听 {ports}。请完全退出闪摊再打开，才会按路由器转发的端口监听。" },
  { pattern: /^公网直拨成功 · 约 (?<ms>\d+) ms$/, template: "公网直拨成功 · 约 {ms} ms" },
  { pattern: /^公网 (?<addr>.+) 直拨失败：检查端口转发\/防火墙，或对方互助未开启\/未在该端口监听$/, template: "公网 {addr} 直拨失败：检查端口转发/防火墙，或对方互助未开启/未在该端口监听" },
  { pattern: /^共享中继可达 · 约 (?<ms>\d+) ms$/, template: "共享中继可达 · 约 {ms} ms" },
  { pattern: /^公网直拨失败，共享中继也不可用：(?<err>.+)$/, template: "公网直拨失败，共享中继也不可用：{err}" },
  { pattern: /^共享中继探测失败：(?<err>.+)$/, template: "共享中继探测失败：{err}" },
  { pattern: /^互助桥不可信 · (?<note>.+)$/, template: "互助桥不可信 · {note}" },
  { pattern: /^公共中继 (?<host>.+)$/, template: "公共中继 {host}" },
  { pattern: /^分享码无法解析: (?<err>.+)$/, template: "分享码无法解析: {err}" },
  { pattern: /^P2P 连接失败（(?<n>\d+) 次）: (?<err>.+)$/, template: "P2P 连接失败（{n} 次）: {err}" },
  { pattern: /^P2P 连接失败: (?<err>.+)$/, template: "P2P 连接失败: {err}" },
  { pattern: /^P2P 连接超时（(?<deadline>.+)）。对方需要正在开张；跨网第一次握手可能要半分钟$/, template: "P2P 连接超时（{deadline}）。对方需要正在开张；跨网第一次握手可能要半分钟" },
  { pattern: /^互助中继连接失败（(?<n>\d+) 次）: (?<err>.+)$/, template: "互助中继连接失败（{n} 次）: {err}" },
  { pattern: /^互助中继连接超时（(?<deadline>.+)）$/, template: "互助中继连接超时（{deadline}）" },
  { pattern: /^绑定 UDP IPv6 (?<port>\d+) 失败: (?<err>.+)$/, template: "绑定 UDP IPv6 {port} 失败: {err}" },
  { pattern: /^绑定 UDP (?<port>\d+) 失败: (?<err>.+)$/, template: "绑定 UDP {port} 失败: {err}" },
  { pattern: /^启动 P2P 节点失败: (?<err>.+)$/, template: "启动 P2P 节点失败: {err}" },
  { pattern: /^这个文件夹里没有可以展出的(?<kind>.+)$/, template: "这个文件夹里没有可以展出的{kind}" },
  { pattern: /^127\.0\.0\.1:(?<port>\d+) 没有在监听。先在本机把应用跑起来。$/, template: "127.0.0.1:{port} 没有在监听。先在本机把应用跑起来。" },
  { pattern: /^打开加密流失败: (?<err>.+)$/, template: "打开加密流失败: {err}" },
  { pattern: /^结束密码确认失败: (?<err>.+)$/, template: "结束密码确认失败: {err}" },
  { pattern: /^无法读取 PDF：(?<err>.+)$/, template: "无法读取 PDF：{err}" },
  { pattern: /^无法转换 Word：(?<err>.+)$/, template: "无法转换 Word：{err}" },
  { pattern: /^无法读取文件夹：(?<err>.+)$/, template: "无法读取文件夹：{err}" },
  { pattern: /^无法创建输出目录：(?<err>.+)$/, template: "无法创建输出目录：{err}" },
  { pattern: /^无法保存文件：(?<err>.+)$/, template: "无法保存文件：{err}" },
  { pattern: /^无法写入输出文件：(?<err>.+)$/, template: "无法写入输出文件：{err}" },
  { pattern: /^无法压缩文档内容：(?<err>.+)$/, template: "无法压缩文档内容：{err}" },
  { pattern: /^无法读取 (?<path>.+)：(?<err>.+)$/, template: "无法读取 {path}：{err}" },
  { pattern: /^输入不存在：(?<path>.+)$/, template: "输入不存在：{path}" },
  { pattern: /^清单校验失败：(?<err>.+)$/, template: "清单校验失败：{err}" },
  { pattern: /^清单里的路径不安全：(?<path>.+)$/, template: "清单里的路径不安全：{path}" },
  { pattern: /^无法读取图片元数据：(?<err>.+)$/, template: "无法读取图片元数据：{err}" },
  { pattern: /^无法创建回收目录：(?<err>.+)$/, template: "无法创建回收目录：{err}" },
  { pattern: /^路径不安全：(?<path>.+)$/, template: "路径不安全：{path}" },
  { pattern: /^路径越界：(?<path>.+)$/, template: "路径越界：{path}" },
  { pattern: /^不是文件：(?<path>.+)$/, template: "不是文件：{path}" },
  { pattern: /^无法创建保存目录：(?<err>.+)$/, template: "无法创建保存目录：{err}" },
  { pattern: /^无法写入分享卡片：(?<err>.+)$/, template: "无法写入分享卡片：{err}" },
  { pattern: /^无法写入索引页：(?<err>.+)$/, template: "无法写入索引页：{err}" },
  { pattern: /^文件超过 (?<n>\d+) MiB$/, template: "文件超过 {n} MiB" },
];

export function localizeBackendText(message: string): string {
  if (currentLocale === "zh") {
    return message;
  }
  const exact = localizeMessage(message);
  if (exact !== message) {
    return exact;
  }
  for (const entry of BACKEND_PATTERNS) {
    const match = entry.pattern.exec(message);
    if (!match) {
      continue;
    }
    const vars: Record<string, string> = {};
    for (const [key, value] of Object.entries(match.groups ?? {})) {
      if (value !== undefined) {
        vars[key] = value;
      }
    }
    if (entry.template === "互助桥不可信 · {note}") {
      return t(entry.template, { note: localizeBackendText(vars.note ?? "") });
    }
    return fill(localizeMessage(entry.template), vars);
  }
  return message;
}

export function t(zh: string, vars?: Record<string, string | number>): string {
  const translated = localizeMessage(zh, currentLocale);
  return fill(translated, vars);
}

export function localize(message: string): string {
  return t(message);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type I18nValue = {
  locale: Locale;
  mode: LocaleMode;
  setMode: (mode: LocaleMode) => void;
  t: typeof t;
  localize: typeof localize;
};

const LocaleContext = createContext<I18nValue>({
  locale: currentLocale,
  mode: currentMode,
  setMode: setLocaleMode,
  t,
  localize,
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState(() => ({ locale: currentLocale, mode: currentMode }));

  useEffect(() => subscribe(() => setSnapshot({ locale: currentLocale, mode: currentMode })), []);

  useEffect(() => {
    const lang = snapshot.locale === "zh" ? "zh-CN" : "en";
    const title = snapshot.locale === "zh" ? "闪摊 PopStall" : "PopStall";
    document.documentElement.lang = lang;
    document.title = title;
    void (async () => {
      try {
        const window = getCurrentWebviewWindow();
        await window.setTitle(title);
      } catch (error) {
        if (import.meta.env.DEV) console.debug("window title skipped", error);
      }
    })();
  }, [snapshot.locale]);

  return (
    <LocaleContext.Provider
      value={{
        locale: snapshot.locale,
        mode: snapshot.mode,
        setMode: setLocaleMode,
        t,
        localize,
      }}
    >
      {children}
    </LocaleContext.Provider>
  );
}

export function useI18n(): I18nValue {
  return useContext(LocaleContext);
}
