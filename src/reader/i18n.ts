import { EN } from "../i18n/dictionary";

type Vars = Record<string, string | number>;
type Locale = "zh" | "en";

const LOCAL_EN: Record<string, string> = {
  "找文件名": "Find a file",
  "找章节": "Find chapter",
  "找曲目": "Find a track",
  "找剧集 / 文件": "Find an episode / file",
  "护眼纸色": "Paper color",
  "缩小字号": "Smaller text",
  "放大字号": "Larger text",
  "选位置…": "Choose a location…",
  "上一页": "Previous page",
  "下一页": "Next page",
  "章节目录": "Chapters",
  "阅读设置": "Reading settings",
  "纸色": "Paper",
  "字号": "Text size",
  "目录没有打开。": "The catalogue could not be opened.",
  "这个主题里还没有可以展示的文件。": "There are no files to show in this gallery yet.",
  "选一个章节。": "Pick a chapter.",
  "正在翻开…": "Opening…",
  "这一章是空的。": "This chapter is empty.",
  "这一章打不开（{status}）。换一章或返回重进摊位。":
    "This chapter cannot be opened ({status}). Try another chapter or re-enter the stall.",
  "这一章加载失败：{error}": "This chapter failed to load: {error}",
  "解出来没有可读文字。若是扫描版，请改用文档主题看 PDF。":
    "No readable text was found. If this is a scan, open the PDF in the Documents gallery.",
  "第 {n} / {m} 页": "Page {n} / {m}",
  "先列出 {n} 个。用搜索把范围缩小。": "Showing {n} items. Search to narrow the list.",
  "文件太多，这次只铺开了前面的一部分。": "There are many files; only the first batch is shown.",
  "点开看原图，可缩放拖拽，也可下载。": "Open an image to zoom, drag, or download it.",
  "瀑布错落排布，点开看原图；可缩放拖拽，也可下载。":
    "Masonry layout — open an image to zoom, drag, or download.",
  "点开展开，再点看原图；也可下载。": "Tap to expand, tap again for the full image; download anytime.",
  "左右横滑浏览，点开看原图；也可下载。": "Swipe sideways to browse, tap to open; download anytime.",
  "再点一次看原图": "Tap again for full image",
  "点一首听；下载会弹出系统保存位置。": "Pick a track to play; download asks where to save it.",
  "点一集再播；下载会弹出系统保存位置。": "Pick an episode to play; download asks where to save it.",
  "选一份打开；下载会弹出系统保存位置。": "Pick a document to open; download asks where to save it.",
  "从左边选章节。字号和纸色会记住。": "Pick a chapter on the left. Text size and paper color are remembered.",
  "已暂停": "Paused",
  "正在听": "Playing",
  "准备好了": "Ready",
  "选一首": "Pick a track",
  "点曲目开始听 · 不会自动出声": "Pick a track to play · playback does not start automatically",
  "循环": "Loop",
  "循环·开": "Loop on",
  "播不了": "Cannot play",
  "请再点一次": "Please try again",
  "影院模式": "Theater mode",
  "点左侧一集再播": "Pick an episode on the left to play",
  "正在播": "Playing",
  "最后一集看完了": "You finished the last episode",
  "选一份文档打开。": "Pick a document to open.",
  "这份文档打不开": "This document cannot be opened",
  "正在拉取 …": "Fetching…",
  "正在排版 PDF…": "Laying out PDF…",
  "关闭": "Close",
  "上一张": "Previous image",
  "下一张": "Next image",
  "适应窗口": "Fit window",
  "实际大小": "Actual size",
  "下载": "Download",
  "上一首": "Previous",
  "下一首": "Next",
  "日间": "Day",
  "浅绿": "Green",
  "夜间": "Night",
};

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
    return "en";
  }
  return "en";
}

function fill(template: string, vars?: Vars): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars?.[key];
    return value === undefined ? match : String(value);
  });
}

export function t(zh: string, vars?: Vars): string {
  const translated = detectLocale() === "en" ? EN[zh] ?? LOCAL_EN[zh] ?? zh : zh;
  return fill(translated, vars);
}
