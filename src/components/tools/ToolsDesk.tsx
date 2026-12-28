import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Droplets,
  Eraser,
  FileSearch,
  FileDiff,
  FileStack,
  FileText,
  Files,
  FolderCog,
  FolderSearch,
  Gamepad2,
  Image as ImageIcon,
  ImageDown,
  ImageMinus,
  Images,
  ListTree,
  PencilLine,
  Presentation,
  QrCode,
  ScanText,
  Share2,
  Sheet,
  Scissors,
  ShieldCheck,
  Table2,
  Type,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import { t } from "../../i18n";
import { cn } from "../../lib/utils";
import { ArchiveTool } from "./ArchiveTool";
import { BatchRename } from "./BatchRename";
import { CsvToolbox } from "./CsvToolbox";
import { BigFiles } from "./BigFiles";
import { CalendarTool } from "./CalendarTool";
import { ChartTool } from "./ChartTool";
import { DateArchive } from "./DateArchive";
import { DocConvert } from "./DocConvert";
import { DocDiff } from "./DocDiff";
import { DocMetadata } from "./DocMetadata";
import { DocTextExtract } from "./DocTextExtract";
import { FolderDiff } from "./FolderDiff";
import { DuplicateCleaner } from "./DuplicateCleaner";
import { FolderIndex } from "./FolderIndex";
import { ImageFormatTool } from "./ImageFormatTool";
import { ImageMark } from "./ImageMark";
import { ImageShrink } from "./ImageShrink";
import { MetadataClean } from "./MetadataClean";
import { OcrImages } from "./OcrImages";
import { PdfExtraTool } from "./PdfExtraTool";
import { PdfToolbox } from "./PdfToolbox";
import { PptText } from "./PptText";
import { Preflight } from "./Preflight";
import { QrBatchTool } from "./QrBatchTool";
import { ShareAudit } from "./ShareAudit";
import { ShareCard } from "./ShareCard";
import { SimilarImages } from "./SimilarImages";
import { SplitArchive } from "./SplitArchive";
import { TableDiff } from "./TableDiff";
import { TextTool } from "./TextTool";
import { WechatScreenshots } from "./WechatScreenshots";
import { XlsxToolbox } from "./XlsxToolbox";
import { YysAssist } from "./YysAssist";

type CategoryId = "document" | "image" | "file" | "share" | "game";

type ToolEntry = {
  id: string;
  title: string;
  summary: string;
  detail: string;
  icon: LucideIcon;
  badge: string;
  category: CategoryId;
};

const CATEGORIES: { id: CategoryId; label: string; icon: LucideIcon }[] = [
  { id: "document", label: "文档处理", icon: FileText },
  { id: "image", label: "图片处理", icon: ImageIcon },
  { id: "file", label: "文件管理", icon: FolderCog },
  { id: "share", label: "分享与发布", icon: Share2 },
  { id: "game", label: "阴阳师辅助", icon: Gamepad2 },
];

const TOOL_COMPONENTS: Record<string, ComponentType> = {
  "yys-assist": YysAssist,
  "wechat-screenshots": WechatScreenshots,
  "doc-convert": DocConvert,
  "pdf-toolbox": PdfToolbox,
  "pdf-extra": PdfExtraTool,
  "csv-toolbox": CsvToolbox,
  "xlsx-toolbox": XlsxToolbox,
  "text-tool": TextTool,
  "ppt-text": PptText,
  "chart-tool": ChartTool,
  "big-files": BigFiles,
  "calendar-tool": CalendarTool,
  "image-mark": ImageMark,
  "table-diff": TableDiff,
  "doc-diff": DocDiff,
  "folder-diff": FolderDiff,
  "split-archive": SplitArchive,
  "date-archive": DateArchive,
  "qr-batch": QrBatchTool,
  "doc-text-extract": DocTextExtract,
  "doc-metadata": DocMetadata,
  "ocr-images": OcrImages,
  "batch-rename": BatchRename,
  "archive-tool": ArchiveTool,
  "share-audit": ShareAudit,
  "preflight": Preflight,
  "duplicate-cleaner": DuplicateCleaner,
  "similar-images": SimilarImages,
  "metadata-clean": MetadataClean,
  "image-format": ImageFormatTool,
  "share-card": ShareCard,
  "folder-index": FolderIndex,
  "image-shrink": ImageShrink,
};

const TOOLS: ToolEntry[] = [
  {
    id: "doc-convert",
    title: t("文档转换"),
    summary: t("PDF 转 Word，Word 转 PDF，本地完成不上传。"),
    detail: t("支持单个文件或整个文件夹；扫描版 PDF 需要先 OCR。"),
    icon: FileText,
    badge: t("PDF · Word"),
    category: "document",
  },
  {
    id: "pdf-toolbox",
    title: t("PDF 工具箱"),
    summary: t("合并 PDF、按页重排、按页拆成多个文件，或把图片做成 PDF。"),
    detail: t("全部在本机处理；整理页面可重排、删除和旋转。"),
    icon: FileStack,
    badge: t("合并 · 整理 · 拆分"),
    category: "document",
  },
  {
    id: "pdf-extra",
    title: t("PDF 页面工具"),
    summary: t("PDF 导出图片、扫描件瘦身、加页码和文字水印。"),
    detail: t("最高 300 页；扫描件瘦身会把页面转成图片，文字不再可选中。"),
    icon: FileStack,
    badge: t("导出 · 压缩 · 标记"),
    category: "document",
  },
  {
    id: "csv-toolbox",
    title: t("表格工具箱"),
    summary: t("CSV 编码转换、合并、按行拆分和去重。"),
    detail: t("全部在本机处理；输出统一为 UTF-8，原文件不动。"),
    icon: Table2,
    badge: t("CSV · UTF-8"),
    category: "document",
  },
  {
    id: "xlsx-toolbox",
    title: t("Excel 工具箱"),
    summary: t("Excel 与 CSV 互转、合并工作簿、按行拆分和去重。"),
    detail: t("按工作表导出 CSV；合并要求表头一致，原文件不动。"),
    icon: Sheet,
    badge: t("XLSX · 互转"),
    category: "document",
  },
  {
    id: "text-tool",
    title: t("文本工具箱"),
    summary: t("整个文件夹批量查找替换、GBK / UTF-8 编码转换和按行筛选。"),
    detail: t("查找可切换为正则；输出新文件，原文件不动。"),
    icon: Type,
    badge: t("正则 · 编码"),
    category: "document",
  },
  {
    id: "ppt-text",
    title: t("PPT 文字提取"),
    summary: t("按页提取 PPTX 里的文字，导出 TXT 或 Markdown。"),
    detail: t("图片里的文字不会被提取；旧版 .ppt 需先转换。"),
    icon: Presentation,
    badge: t("PPTX · 逐页"),
    category: "document",
  },
  {
    id: "chart-tool",
    title: t("CSV 一键图表"),
    summary: t("把 CSV / Excel 的数据做成可在 Excel 里编辑的原生图表。"),
    detail: t("支持柱状、条形、折线和饼图；可指定分类列和数据列。"),
    icon: BarChart3,
    badge: t("XLSX · 图表"),
    category: "document",
  },
  {
    id: "table-diff",
    title: t("两表对账"),
    summary: t("按主键列比较两份 Excel / CSV，找出缺失行和不同的字段。"),
    detail: t("生成含摘要、仅左、仅右、字段不同的 Excel 报告。"),
    icon: Table2,
    badge: t("XLSX · CSV"),
    category: "document",
  },
  {
    id: "doc-diff",
    title: t("文档版本对比"),
    summary: t("比较两个文档的文字差异，生成并排的 HTML 报告。"),
    detail: t("支持 TXT、Markdown、PDF 和 DOCX；原文件不动。"),
    icon: FileDiff,
    badge: t("HTML · TXT"),
    category: "document",
  },
  {
    id: "doc-text-extract",
    title: t("文档提取文字"),
    summary: t("把 PDF 或 Word 里的文字提取成 TXT 或 Markdown。"),
    detail: t("适合复制、检索和二次整理；扫描版 PDF 仍需要 OCR。"),
    icon: Type,
    badge: t("PDF · Word · TXT"),
    category: "document",
  },
  {
    id: "doc-metadata",
    title: t("Word 元数据清洗"),
    summary: t("清掉 DOCX 里的作者、公司、修订人等文档属性。"),
    detail: t("正文和排版保持不变，输出到新文件夹。"),
    icon: Eraser,
    badge: t("DOCX · 本地"),
    category: "document",
  },
  {
    id: "wechat-screenshots",
    title: t("微信截图整理"),
    summary: t("按聊天时间给截图排序，再生成每页多张的 Word 文档。"),
    detail: t("支持图片文件夹、.doc / .docx、单张图片；可手动调序。"),
    icon: Images,
    badge: t("OCR · Word"),
    category: "image",
  },
  {
    id: "ocr-images",
    title: t("图片文字识别"),
    summary: t("用系统自带的 OCR 识别截图和照片，导出可复制的文本。"),
    detail: t("每张图片单独输出并附汇总；Windows 需要中文语言包。"),
    icon: ScanText,
    badge: t("OCR · TXT / MD"),
    category: "image",
  },
  {
    id: "image-shrink",
    title: t("图片瘦身"),
    summary: t("批量缩小过大的图片，输出到新文件夹，原图不动。"),
    detail: t("支持 jpg、png、webp；压缩后更大时保留原图副本。"),
    icon: ImageDown,
    badge: t("JPG · PNG · WEBP"),
    category: "image",
  },
  {
    id: "image-format",
    title: t("图片格式与日期"),
    summary: t("批量转换 JPG / PNG / WEBP，或按拍摄日期重命名。"),
    detail: t("优先读取 EXIF 拍摄时间；没有时可改用文件修改时间。"),
    icon: ImageIcon,
    badge: t("转换 · EXIF"),
    category: "image",
  },
  {
    id: "similar-images",
    title: t("相似图片清理"),
    summary: t("用感知哈希找出构图相近的图片，保留更清晰的一张。"),
    detail: t("支持 jpg、png、webp；相似度可选严格、标准、宽松。"),
    icon: ImageMinus,
    badge: t("dHash · 相似图片"),
    category: "image",
  },
  {
    id: "image-mark",
    title: t("图片水印与长图拼接"),
    summary: t("给图片批量加文字水印，或把多张图片拼成一张长图。"),
    detail: t("使用本机中文字体渲染；输出 PNG，原图不动。"),
    icon: Droplets,
    badge: t("水印 · 拼接"),
    category: "image",
  },
  {
    id: "metadata-clean",
    title: t("图片元数据清洗"),
    summary: t("把照片重新编码到新文件夹，去掉 EXIF、GPS、XMP 和 IPTC。"),
    detail: t("支持 jpg、png、webp；原图和文档不会被改动。"),
    icon: Eraser,
    badge: t("EXIF · 本地"),
    category: "image",
  },
  {
    id: "batch-rename",
    title: t("批量重命名"),
    summary: t("按前缀、后缀、查找替换和序号批量改名，先预览再执行。"),
    detail: t("不会覆盖已有文件；执行后可一键撤销。"),
    icon: PencilLine,
    badge: t("预览 · 撤销"),
    category: "file",
  },
  {
    id: "duplicate-cleaner",
    title: t("重复文件清理"),
    summary: t("找出内容完全相同的文件，把多余副本移到可恢复的回收目录。"),
    detail: t("先按大小分组，再用 BLAKE3 确认；不会直接删除。"),
    icon: Files,
    badge: t("BLAKE3 · 去重"),
    category: "file",
  },
  {
    id: "archive-tool",
    title: t("压缩与加密"),
    summary: t("打包 / 解压 ZIP，用密码加密文件后再发送。"),
    detail: t("Argon2id + AES-256-GCM；密码不保存，忘记后无法恢复。"),
    icon: ShieldCheck,
    badge: t("ZIP · AES-256"),
    category: "file",
  },
  {
    id: "folder-diff",
    title: t("文件夹对比"),
    summary: t("按路径和内容校验两个文件夹，找出新增、缺失和改动的文件。"),
    detail: t("BLAKE3 校验内容，输出 HTML 报告与 TXT 清单。"),
    icon: FolderSearch,
    badge: t("BLAKE3 · 报告"),
    category: "file",
  },
  {
    id: "split-archive",
    title: t("大文件分卷压缩"),
    summary: t("把大文件拆成多个小卷，方便发邮件，也可合并回 ZIP。"),
    detail: t("每卷 1-100 MB，可逐卷加密；输出不改动原文件。"),
    icon: Scissors,
    badge: t("分卷 · 加密"),
    category: "file",
  },
  {
    id: "big-files",
    title: t("大文件扫描"),
    summary: t("找出最占空间的文件，按类型汇总，生成 HTML 报告和 TXT 清单。"),
    detail: t("只读取不改动文件；先看清占用再决定清理。"),
    icon: FileSearch,
    badge: t("报告 · 只读"),
    category: "file",
  },
  {
    id: "date-archive",
    title: t("按日期归档"),
    summary: t("按拍摄或修改日期把文件归入 年/月 文件夹，可预览和撤销。"),
    detail: t("照片优先读取 EXIF；生成撤销清单，随时恢复。"),
    icon: CalendarDays,
    badge: t("EXIF · 撤销"),
    category: "file",
  },
  {
    id: "calendar-tool",
    title: t("日程表转日历"),
    summary: t("把 CSV / Excel 的日程表转成 .ics，导入 Outlook 或系统日历。"),
    detail: t("默认取标题、开始、结束三列；支持北京时间写法。"),
    icon: CalendarDays,
    badge: t("ICS · 日历"),
    category: "share",
  },
  {
    id: "share-audit",
    title: t("分享体检"),
    summary: t("扫描照片定位、大文件和敏感文件名，生成干净副本和 BLAKE3 清单。"),
    detail: t("只在本机处理，校验时可确认文件未被改动。"),
    icon: ShieldCheck,
    badge: t("BLAKE3 · EXIF"),
    category: "share",
  },
  {
    id: "preflight",
    title: t("发布前体检"),
    summary: t("分享前检查系统垃圾、空文件夹、跨平台文件名、大文件和照片元数据。"),
    detail: t("垃圾移到回收目录，文件名只做保守修复；元数据需确认后再处理。"),
    icon: ClipboardCheck,
    badge: t("扫描 · 一键清理"),
    category: "share",
  },
  {
    id: "share-card",
    title: t("分享卡片"),
    summary: t("把摊位名和分享码排成一张 PNG 图片，方便发到聊天里。"),
    detail: t("本地生成，长分享码会自动换行。"),
    icon: Share2,
    badge: t("PNG · 分享码"),
    category: "share",
  },
  {
    id: "qr-batch",
    title: t("二维码生成"),
    summary: t("把文字、Wi-Fi 信息或 CSV 清单生成二维码，导出 PNG / SVG。"),
    detail: t("全部在本机生成，内容不会上传到在线服务。"),
    icon: QrCode,
    badge: t("PNG · SVG"),
    category: "share",
  },
  {
    id: "folder-index",
    title: t("文件夹索引"),
    summary: t("给要分享的文件夹生成按类型分组的 HTML 索引页。"),
    detail: t("纯 HTML/CSS，不联网，也不覆盖原来的 index.html。"),
    icon: ListTree,
    badge: t("HTML · 目录"),
    category: "share",
  },
  {
    id: "yys-assist",
    title: t("阴阳师自动点击"),
    summary: t("按顺序循环点击多个屏幕位置，代替重复的手动点击。"),
    detail: t("位置和条目可变（默认2个），可配置坐标/等待/每次点击次数/循环与偏移；支持 macOS / Windows，可读取当前鼠标坐标。"),
    icon: Gamepad2,
    badge: t("桌面 · 点击"),
    category: "game",
  },
];

export function ToolsDesk() {
  const [active, setActive] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryId | null>(null);
  const selected = TOOLS.find((tool) => tool.id === active);
  const ToolView = selected ? TOOL_COMPONENTS[selected.id] : null;
  const visibleCategories = CATEGORIES.filter((item) => !category || item.id === category);

  return (
    <section className="plaza-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-contain px-4 py-4 sm:px-6 sm:py-5">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-8">
        {selected ? (
          <>
            <button
              type="button"
              onClick={() => setActive(null)}
              className="focus-ring min-touch inline-flex w-fit items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-xs text-muted transition hover:text-ink"
            >
              <ArrowLeft className="size-3.5" strokeWidth={1.75} />
              {t("返回工具列表")}
            </button>
            {ToolView ? <ToolView /> : null}
          </>
        ) : (
          <>
            <header>
              <div className="flex items-center gap-2 text-ember">
                <Wrench className="size-4" strokeWidth={1.6} />
                <span className="text-[11px] font-medium tracking-wide">{t("顺手的小工具")}</span>
              </div>
              <h2 className="mt-2 font-serif text-2xl font-medium tracking-tight sm:text-3xl">{t("工具")}</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
                {t("这里放着本地就能用的小工具。文件只在你的设备上处理，不会上传。")}
              </p>
            </header>

            <div className="flex flex-wrap gap-2">
              {[
                { id: null as CategoryId | null, label: t("全部"), icon: Wrench },
                ...CATEGORIES,
              ].map((item) => {
                const Icon = item.icon;
                const chosen = category === item.id;
                return (
                  <button
                    key={item.id ?? "all"}
                    type="button"
                    onClick={() => setCategory(item.id)}
                    className={cn(
                      "focus-ring min-touch inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition",
                      chosen
                        ? "border-ember/30 bg-clay text-ember-dark"
                        : "border-line bg-card text-muted hover:text-ink",
                    )}
                  >
                    <Icon className="size-3.5" strokeWidth={1.75} />
                    {t(item.label)}
                  </button>
                );
              })}
            </div>

            {visibleCategories.map((group) => {
              const items = TOOLS.filter((tool) => tool.category === group.id);
              if (items.length === 0) return null;
              const Icon = group.icon;
              return (
                <section key={group.id} className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Icon className="size-4 text-ember" strokeWidth={1.7} />
                    <h3 className="text-[13px] font-medium text-ink">{t(group.label)}</h3>
                    <span className="rounded-full bg-sidebar px-2 py-0.5 text-[10px] text-muted">
                      {items.length}
                    </span>
                  </div>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {items.map((tool) => {
                      const ToolIcon = tool.icon;
                      return (
                        <li key={tool.id}>
                          <button
                            type="button"
                            onClick={() => setActive(tool.id)}
                            className={cn(
                              "focus-ring min-touch group flex w-full flex-col items-start gap-3 rounded-[1.3rem] border border-line bg-card p-4 text-left shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition",
                              "hover:border-line-strong hover:shadow-[0_8px_24px_rgba(28,25,23,0.06)]",
                            )}
                          >
                            <span className="flex w-full items-start gap-3">
                              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sidebar text-ember">
                                <ToolIcon className="size-5" strokeWidth={1.6} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="text-[15px] font-medium text-ink">{tool.title}</span>
                                  <span className="rounded-full bg-sidebar px-2 py-0.5 text-[10px] text-muted">
                                    {tool.badge}
                                  </span>
                                </span>
                                <span className="mt-1 block text-[13px] leading-5 text-muted">
                                  {tool.summary}
                                </span>
                              </span>
                              <ChevronRight className="mt-2 size-4 shrink-0 text-soft transition group-hover:translate-x-0.5" strokeWidth={1.75} />
                            </span>
                            <span className="text-[11px] leading-5 text-soft">{tool.detail}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}

            <p className="text-[11px] leading-5 text-soft">
              {t("文件只在你的设备上处理，不会上传；输出默认写到源文件夹旁的「整理」文件夹。")}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
