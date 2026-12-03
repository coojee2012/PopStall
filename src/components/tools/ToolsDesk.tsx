import { ArrowLeft, ChevronRight, FileText, Images, Wrench } from "lucide-react";
import { useState } from "react";
import { t } from "../../i18n";
import { cn } from "../../lib/utils";
import { DocConvert } from "./DocConvert";
import { WechatScreenshots } from "./WechatScreenshots";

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
  ];
  const selected = tools.find((tool) => tool.id === active);

  return (
    <section className="plaza-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-6">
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
            {selected.id === "wechat-screenshots" ? <WechatScreenshots /> : <DocConvert />}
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
