import { ChevronLeft, ChevronRight, Download, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import SpotlightCard from "../../components/bits/SpotlightCard";
import { Button } from "../../components/ui/button";
import { t } from "../i18n";
import { displayName, formatSize } from "../lib/catalog";
import { useReader } from "../store";
import { MediaRow, MediaShell } from "./MediaShell";

type PdfViewport = { width: number; height: number };
type PdfPage = {
  getViewport: (params: { scale: number }) => PdfViewport;
  render: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewport;
  }) => { promise: Promise<void>; cancel: () => void };
};
type PdfDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPage>;
  destroy: () => Promise<void>;
};
type PdfModule = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (params: { data: ArrayBuffer }) => { promise: Promise<PdfDocument> };
};

function isPdfModule(value: unknown): value is PdfModule {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { GlobalWorkerOptions?: unknown; getDocument?: unknown };
  return (
    typeof candidate.GlobalWorkerOptions === "object" &&
    candidate.GlobalWorkerOptions !== null &&
    typeof candidate.getDocument === "function"
  );
}

export function DocumentReader() {
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const paper = useReader((state) => state.paper);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const setQuery = useReader((state) => state.setQuery);
  const download = useReader((state) => state.download);

  const [selectedPath, setSelectedPath] = useState("");
  const [status, setStatus] = useState(() => t("选一份文档打开。"));
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef<PdfDocument | null>(null);
  const renderRef = useRef<{ cancel: () => void } | null>(null);
  const tokenRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const measure = () => setContainerWidth(viewportRef.current?.clientWidth ?? 0);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      controllerRef.current?.abort();
      renderRef.current?.cancel();
      if (docRef.current) void docRef.current.destroy().catch(() => undefined);
    };
  }, []);

  async function open(item: (typeof shown)[number]): Promise<void> {
    const token = ++tokenRef.current;
    controllerRef.current?.abort();
    renderRef.current?.cancel();
    if (docRef.current) {
      void docRef.current.destroy().catch(() => undefined);
      docRef.current = null;
    }
    setSelectedPath(item.path);
    setPage(1);
    setNumPages(0);
    setStatus(t("正在拉取 …"));

    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const response = await fetch(item.path, { signal: controller.signal });
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.arrayBuffer();
      if (token !== tokenRef.current) return;
      setStatus(t("正在排版 PDF…"));
      const moduleUrl = "/_stall/pdfjs/pdf.min.mjs";
      const imported: unknown = await import(/* @vite-ignore */ moduleUrl);
      if (!isPdfModule(imported)) throw new Error("pdfjs unavailable");
      imported.GlobalWorkerOptions.workerSrc = "/_stall/pdfjs/pdf.worker.min.mjs";
      const pdf = await imported.getDocument({ data }).promise;
      if (token !== tokenRef.current) {
        await pdf.destroy().catch(() => undefined);
        return;
      }
      docRef.current = pdf;
      setNumPages(pdf.numPages);
      setStatus(t("准备好了"));
    } catch {
      if (token === tokenRef.current) setStatus(t("这份文档打不开"));
    }
  }

  useEffect(() => {
    const pdf = docRef.current;
    if (!pdf || numPages === 0 || containerWidth === 0) return;
    let cancelled = false;
    const token = tokenRef.current;
    const render = async () => {
      try {
        renderRef.current?.cancel();
        const pdfPage = await pdf.getPage(page);
        if (cancelled || token !== tokenRef.current) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const cssScale = Math.min(2.2, Math.max(0.4, containerWidth / base.width));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const viewport = pdfPage.getViewport({ scale: cssScale * dpr });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${base.width * cssScale}px`;
        canvas.style.height = `${base.height * cssScale}px`;
        const task = pdfPage.render({ canvasContext: context, viewport });
        renderRef.current = task;
        await task.promise;
      } catch {
        if (!cancelled && token === tokenRef.current) setStatus(t("这份文档打不开"));
      }
    };
    void render();
    return () => {
      cancelled = true;
      renderRef.current?.cancel();
    };
  }, [page, numPages, containerWidth]);

  const selected = shown.find((item) => item.path === selectedPath) ?? null;

  return (
    <MediaShell
      hint={t("选一份打开；下载会弹出系统保存位置。")}
      icon={<FileText className="size-4 shrink-0 opacity-70" />}
      list={
        <ul className="space-y-1">
          {shown.map((item, row) => (
            <MediaRow
              active={selectedPath === item.path}
              index={row}
              key={item.path}
              meta={formatSize(item.size)}
              onClick={() => void open(item)}
              title={displayName(item.title, 36)}
            />
          ))}
        </ul>
      }
      onQuery={setQuery}
      paper={paper}
      placeholder={t("找文件名")}
      query={query}
      stage={
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 md:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-serif text-[1.05rem] font-medium tracking-tight">
                {selected ? displayName(selected.title, 48) : t("选一份文档打开。")}
              </p>
              <p className="text-xs opacity-60">{status}</p>
            </div>
            <Button
              disabled={!selected || downloadBusy[selected.path] === true}
              onClick={() => {
                if (selected) download(selected);
              }}
              size="sm"
              variant="quiet"
            >
              <Download className="size-4" />
              {selected && downloadBusy[selected.path] === true ? t("请再点一次") : t("下载")}
            </Button>
          </div>
          <SpotlightCard
            className="min-h-0 flex-1 overflow-hidden rounded-[1.35rem] border border-current/10 bg-white/70 shadow-[0_20px_50px_rgba(36,25,16,0.08)]"
            size={260}
            spotlightColor="rgba(180, 83, 9, 0.12)"
          >
            <div className="plaza-scroll h-full overflow-auto overscroll-contain" ref={viewportRef}>
              <div className="flex min-h-full items-start justify-center p-4">
                <canvas className="block max-w-none rounded-md shadow-[0_8px_30px_rgba(0,0,0,0.08)]" ref={canvasRef} />
              </div>
            </div>
          </SpotlightCard>
          <div className="flex items-center justify-center gap-3">
            <Button
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              size="sm"
              variant="quiet"
            >
              <ChevronLeft className="size-4" />
              {t("上一页")}
            </Button>
            <span className="text-xs tabular-nums opacity-70">
              {t("第 {n} / {m} 页", { n: page, m: Math.max(1, numPages) })}
            </span>
            <Button
              disabled={numPages === 0 || page >= numPages}
              onClick={() => setPage((value) => Math.min(numPages, value + 1))}
              size="sm"
              variant="quiet"
            >
              {t("下一页")}
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      }
    />
  );
}
