import {
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  Eraser,
  FileStack,
  FileText,
  Files,
  ImageDown,
  ImageMinus,
  Images,
  ListTree,
  PencilLine,
  Share2,
  ShieldCheck,
  Table2,
  Type,
  Wrench,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import { t } from "../../i18n";
import { cn } from "../../lib/utils";
import { BatchRename } from "./BatchRename";
import { CsvToolbox } from "./CsvToolbox";
import { DocConvert } from "./DocConvert";
import { DocMetadata } from "./DocMetadata";
import { DocTextExtract } from "./DocTextExtract";
import { DuplicateCleaner } from "./DuplicateCleaner";
import { FolderIndex } from "./FolderIndex";
import { ImageShrink } from "./ImageShrink";
import { MetadataClean } from "./MetadataClean";
import { PdfToolbox } from "./PdfToolbox";
import { Preflight } from "./Preflight";
import { ShareAudit } from "./ShareAudit";
import { ShareCard } from "./ShareCard";
import { SimilarImages } from "./SimilarImages";
import { WechatScreenshots } from "./WechatScreenshots";

const TOOL_COMPONENTS: Record<string, ComponentType> = {
  "wechat-screenshots": WechatScreenshots,
  "doc-convert": DocConvert,
  "pdf-toolbox": PdfToolbox,
  "csv-toolbox": CsvToolbox,
  "doc-text-extract": DocTextExtract,
  "doc-metadata": DocMetadata,
  "batch-rename": BatchRename,
  "share-audit": ShareAudit,
  "preflight": Preflight,
  "duplicate-cleaner": DuplicateCleaner,
  "similar-images": SimilarImages,
  "metadata-clean": MetadataClean,
  "share-card": ShareCard,
  "folder-index": FolderIndex,
  "image-shrink": ImageShrink,
};

export function ToolsDesk() {
  const [active, setActive] = useState<string | null>(null);
  const tools = [
    {
      id: "wechat-screenshots",
      title: t("微信截图整理"),
      summary: t("按聊天时间给截图排序，再生成每页多张的 Word 文档。"),
      detail: t("支持图片文件夹、.doc / .docx、单张图片；可手动调序。"),
      icon: Images,
      badge: t("OCR · Word"),
    },
    {
      id: "doc-convert",
      title: t("文档转换"),
      summary: t("PDF 转 Word，Word 转 PDF，本地完成不上传。"),
      detail: t("支持单个文件或整个文件夹；扫描版 PDF 需要先 OCR。"),
      icon: FileText,
      badge: t("PDF · Word"),
    },
    {
      id: "pdf-toolbox",
      title: t("PDF 工具箱"),
      summary: t("合并 PDF、按页重排、按页拆成多个文件，或把图片做成 PDF。"),
      detail: t("全部在本机处理；整理页面可重排、删除和旋转；拆分支持 1-3,5,8-10。"),
      icon: FileStack,
      badge: t("合并 · 整理 · 拆分"),
    },
    {
      id: "csv-toolbox",
      title: t("表格工具箱"),
      summary: t("CSV 编码转换、合并、按行拆分和去重。"),
      detail: t("全部在本机处理；输出统一为 UTF-8，原文件不动。"),
      icon: Table2,
      badge: t("CSV · UTF-8"),
    },
    {
      id: "doc-text-extract",
      title: t("文档提取文字"),
      summary: t("把 PDF 或 Word 里的文字提取成 TXT 或 Markdown。"),
      detail: t("适合复制、检索和二次整理；扫描版 PDF 仍需要 OCR。"),
      icon: Type,
      badge: t("PDF · Word · TXT"),
    },
    {
      id: "doc-metadata",
      title: t("Word 元数据清洗"),
      summary: t("清掉 DOCX 里的作者、公司、修订人等文档属性。"),
      detail: t("正文和排版保持不变，输出到新文件夹。"),
      icon: Eraser,
      badge: t("DOCX · 本地"),
    },
    {
      id: "batch-rename",
      title: t("批量重命名"),
      summary: t("按前缀、后缀、查找替换和序号批量改名，先预览再执行。"),
      detail: t("不会覆盖已有文件；执行后可一键撤销。"),
      icon: PencilLine,
      badge: t("预览 · 撤销"),
    },
    {
      id: "share-audit",
      title: t("分享体检"),
      summary: t("扫描照片定位、大文件和敏感文件名，生成干净副本和 BLAKE3 清单。"),
      detail: t("只在本机处理，校验时可确认文件未被改动。"),
      icon: ShieldCheck,
      badge: t("BLAKE3 · EXIF"),
    },
    {
      id: "preflight",
      title: t("发布前体检"),
      summary: t("分享前检查系统垃圾、空文件夹、跨平台文件名、大文件、敏感文件名和照片元数据。"),
      detail: t("垃圾移到回收目录，文件名只做保守修复；元数据需确认后再处理。"),
      icon: ClipboardCheck,
      badge: t("扫描 · 一键清理"),
    },
    {
      id: "duplicate-cleaner",
      title: t("重复文件清理"),
      summary: t("找出内容完全相同的文件，把多余副本移到可恢复的回收目录。"),
      detail: t("先按大小分组，再用 BLAKE3 确认；不会直接删除。"),
      icon: Files,
      badge: t("BLAKE3 · 去重"),
    },
    {
      id: "similar-images",
      title: t("相似图片清理"),
      summary: t("用感知哈希找出构图相近的图片，保留更清晰的一张，其余移到回收目录。"),
      detail: t("支持 jpg、png、webp；相似度可选严格、标准、宽松。"),
      icon: ImageMinus,
      badge: t("dHash · 相似图片"),
    },
    {
      id: "metadata-clean",
      title: t("图片元数据清洗"),
      summary: t("把照片重新编码到新文件夹，去掉 EXIF、GPS、XMP 和 IPTC。"),
      detail: t("支持 jpg、png、webp；原图和文档不会被改动。"),
      icon: Eraser,
      badge: t("EXIF · 本地"),
    },
    {
      id: "share-card",
      title: t("分享卡片"),
      summary: t("把摊位名和分享码排成一张 PNG 图片，方便发到聊天里。"),
      detail: t("本地生成，长分享码会自动换行。"),
      icon: Share2,
      badge: t("PNG · 分享码"),
    },
    {
      id: "folder-index",
      title: t("文件夹索引"),
      summary: t("给要分享的文件夹生成按类型分组的 HTML 索引页。"),
      detail: t("纯 HTML/CSS，不联网，也不覆盖原来的 index.html。"),
      icon: ListTree,
      badge: t("HTML · 目录"),
    },
    {
      id: "image-shrink",
      title: t("图片瘦身"),
      summary: t("批量缩小过大的图片，输出到新文件夹，原图不动。"),
      detail: t("支持 jpg、png、webp；压缩后更大时保留原图副本。"),
      icon: ImageDown,
      badge: t("JPG · PNG · WEBP"),
    },
  ];
  const selected = tools.find((tool) => tool.id === active);
  const ToolView = selected ? TOOL_COMPONENTS[selected.id] : null;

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

            <ul className="grid gap-3 sm:grid-cols-2">
              {tools.map((tool) => {
                const Icon = tool.icon;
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
                          <Icon className="size-5" strokeWidth={1.6} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-[15px] font-medium text-ink">{tool.title}</span>
                            <span className="rounded-full bg-sidebar px-2 py-0.5 text-[10px] text-muted">{tool.badge}</span>
                          </span>
                          <span className="mt-1 block text-[13px] leading-5 text-muted">{tool.summary}</span>
                        </span>
                        <ChevronRight className="mt-2 size-4 shrink-0 text-soft transition group-hover:translate-x-0.5" strokeWidth={1.75} />
                      </span>
                      <span className="text-[11px] leading-5 text-soft">{tool.detail}</span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <p className="text-[11px] leading-5 text-soft">
              {t("tools 目录里的脚本会逐步搬到这里。想加哪个，告诉我就行。")}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
