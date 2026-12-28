import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { t } from "../i18n";
import type {
  AppPlatform,
  ArchiveResult,
  AuditCleanResult,
  AuditScan,
  AuditVerifyResult,
  BigFilesOptions,
  BigFilesResult,
  BuildResult,
  CalendarOptions,
  CalendarResult,
  ChartOptions,
  ChartResult,
  ConvertDirection,
  ConvertResult,
  CsvOptions,
  CsvResult,
  DateArchiveApplyResult,
  DateArchiveOptions,
  DateArchivePlan,
  DateArchiveUndoResult,
  DedupeRemoveResult,
  DocDiffResult,
  DedupeScan,
  DocMetaResult,
  DocTextResult,
  FolderDiffResult,
  FolderIndexResult,
  HelperOffer,
  HelperStatus,
  HostInfo,
  ImageFormatOptions,
  ImageFormatResult,
  ImageMarkOptions,
  ImageMarkResult,
  ImageShrinkResult,
  MetadataCleanResult,
  OcrBatch,
  OcrToolResult,
  PdfCompressResult,
  PdfImagesResult,
  PdfMarkResult,
  PdfMergeResult,
  PdfOrganizeResult,
  PdfRenderResult,
  PdfSplitResult,
  PickedFolder,
  PptTextOptions,
  PptTextResult,
  QrBatchOptions,
  QrBatchResult,
  PlazaSnapshot,
  XlsxOptions,
  XlsxResult,
  PreflightCleanResult,
  PreflightScan,
  RenameApplyResult,
  RenameOptions,
  RenamePlan,
  RenameUndoResult,
  RouteStatus,
  ScanReport,
  ScreenshotPlan,
  SimilarRemoveResult,
  SimilarScan,
  SplitArchiveResult,
  SplitOptions,
  StageInfo,
  TableDiffOptions,
  TableDiffResult,
  TalkSnapshot,
  TextOptions,
  TextResult,
  TrafficSnapshot,
  DownloadRecord,
} from "../types/ipc";

let cachedPlatform: AppPlatform | null = null;

export function inDesktopApp(): boolean {
  return isTauri();
}

export async function getAppPlatform(): Promise<AppPlatform> {
  if (cachedPlatform) {
    return cachedPlatform;
  }
  if (!isTauri()) {
    cachedPlatform = "browser";
    return cachedPlatform;
  }
  try {
    const platform = await invoke<AppPlatform>("app_platform");
    cachedPlatform = platform;
    return cachedPlatform;
  } catch {
    cachedPlatform = "desktop";
    return cachedPlatform;
  }
}

function assertHostApp(): void {
  if (!isTauri()) {
    throw new Error(t("请在闪摊应用中打开此页面"));
  }
}

export async function pickFolder(title?: string): Promise<PickedFolder | null> {
  assertHostApp();
  const platform = await getAppPlatform();
  if (platform === "android") {
    const picked = await invoke<PickedFolder>("pick_saf_folder");
    return picked;
  }
  const selected = await open({
    directory: true,
    multiple: false,
    title: title ?? t("选择要开张的文件夹"),
  });
  if (typeof selected !== "string") {
    return null;
  }
  const parts = selected.split(/[/\\]/).filter(Boolean);
  const label = parts.length > 0 ? parts[parts.length - 1] : selected;
  return { path: selected, label, snapshot: false };
}

/** Desktop only: pick a single screenshot, Word document, or legacy .doc. */
export async function pickImageFile(): Promise<string | null> {
  assertHostApp();
  const platform = await getAppPlatform();
  if (platform === "android") {
    throw new Error(t("手机上请用「选择图片文件夹」"));
  }
  const selected = await open({
    directory: false,
    multiple: false,
    title: t("选择截图或 Word 文档"),
    filters: [
      {
        name: t("截图或 Word"),
        extensions: ["jpg", "jpeg", "png", "webp", "bmp", "doc", "docx"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export function toolWechatPlan(input: string): Promise<ScreenshotPlan> {
  assertHostApp();
  return invoke("tool_wechat_plan", { input });
}

export function toolWechatRecognize(input: string): Promise<OcrBatch> {
  assertHostApp();
  return invoke("tool_wechat_recognize", { input });
}

export function toolWechatBuild(
  input: string,
  output: string,
  perPage: number,
  order?: string[],
): Promise<BuildResult> {
  assertHostApp();
  return invoke("tool_wechat_build", { input, output, perPage, order: order ?? null });
}

export async function pickDocFile(direction: ConvertDirection): Promise<string | null> {
  assertHostApp();
  const platform = await getAppPlatform();
  if (platform === "android") {
    throw new Error(t("手机上请用「选择文件夹」"));
  }
  const pdf = direction === "pdf-to-word";
  const selected = await open({
    directory: false,
    multiple: false,
    title: pdf ? t("选择 PDF 文件") : t("选择 Word 文档"),
    filters: [
      {
        name: pdf ? t("PDF 文件") : t("Word 文档"),
        extensions: pdf ? ["pdf"] : ["docx", "doc"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export function toolConvertPdfToWord(input: string, output?: string): Promise<ConvertResult> {
  assertHostApp();
  return invoke("tool_convert_pdf_to_word", { input, output: output ?? null });
}

export function toolConvertWordToPdf(input: string, output?: string): Promise<ConvertResult> {
  assertHostApp();
  return invoke("tool_convert_word_to_pdf", { input, output: output ?? null });
}

export function toolAuditScan(input: string): Promise<AuditScan> {
  assertHostApp();
  return invoke("tool_audit_scan", { input });
}

export function toolAuditClean(input: string): Promise<AuditCleanResult> {
  assertHostApp();
  return invoke("tool_audit_clean", { input });
}

export function toolAuditVerify(folder: string, manifest: string): Promise<AuditVerifyResult> {
  assertHostApp();
  return invoke("tool_audit_verify", { folder, manifest });
}

export function toolDedupeScan(input: string): Promise<DedupeScan> {
  assertHostApp();
  return invoke("tool_dedupe_scan", { input });
}

export function toolDedupeRemove(input: string, paths: string[]): Promise<DedupeRemoveResult> {
  assertHostApp();
  return invoke("tool_dedupe_remove", { input, paths });
}

export function toolPreflightScan(input: string): Promise<PreflightScan> {
  assertHostApp();
  return invoke("tool_preflight_scan", { input });
}

export function toolPreflightClean(input: string): Promise<PreflightCleanResult> {
  assertHostApp();
  return invoke("tool_preflight_clean", { input });
}

export function toolSimilarScan(input: string, threshold: number): Promise<SimilarScan> {
  assertHostApp();
  return invoke("tool_similar_scan", { input, threshold });
}

export function toolSimilarRemove(input: string, paths: string[]): Promise<SimilarRemoveResult> {
  assertHostApp();
  return invoke("tool_similar_remove", { input, paths });
}

export function toolMetadataClean(input: string): Promise<MetadataCleanResult> {
  assertHostApp();
  return invoke("tool_metadata_clean", { input });
}

export function toolShareQrSvg(text: string): Promise<string> {
  assertHostApp();
  return invoke("tool_share_qr_svg", { text });
}

export function toolShareCardSave(path: string, bytes: number[]): Promise<string> {
  assertHostApp();
  return invoke("tool_share_card_save", { path, bytes });
}

export function toolIndexGenerate(input: string): Promise<FolderIndexResult> {
  assertHostApp();
  return invoke("tool_index_generate", { input });
}

export function toolImageShrink(
  input: string,
  maxEdge: number,
  quality: number,
): Promise<ImageShrinkResult> {
  assertHostApp();
  return invoke("tool_image_shrink", { input, maxEdge, quality });
}

/** Desktop only: pick a single file with the given extensions. */
export async function pickFile(title: string, extensions: string[]): Promise<string | null> {
  assertHostApp();
  const platform = await getAppPlatform();
  if (platform === "android") {
    throw new Error(t("手机上请选择文件夹"));
  }
  const selected = await open({
    directory: false,
    multiple: false,
    title,
    filters: [{ name: title, extensions }],
  });
  return typeof selected === "string" ? selected : null;
}

export function toolPdfMerge(inputs: string[], output?: string): Promise<PdfMergeResult> {
  assertHostApp();
  return invoke("tool_pdf_merge", { inputs, output: output ?? null });
}

export function toolPdfSplit(input: string, ranges: string): Promise<PdfSplitResult> {
  assertHostApp();
  return invoke("tool_pdf_split", { input, ranges });
}

export function toolPdfImages(inputs: string[]): Promise<PdfImagesResult> {
  assertHostApp();
  return invoke("tool_pdf_images", { inputs });
}

export function toolPdfOrganize(
  input: string,
  pages: string,
  rotate: number,
): Promise<PdfOrganizeResult> {
  assertHostApp();
  return invoke("tool_pdf_organize", { input, pages, rotate });
}

export function toolCsvTool(input: string, options: CsvOptions): Promise<CsvResult> {
  assertHostApp();
  return invoke("tool_csv_tool", { input, options });
}

export function toolDocTextExtract(input: string, format: "txt" | "md"): Promise<DocTextResult> {
  assertHostApp();
  return invoke("tool_doc_text_extract", { input, format });
}

export function toolDocMetadataClean(input: string): Promise<DocMetaResult> {
  assertHostApp();
  return invoke("tool_doc_metadata_clean", { input });
}

export function toolRenamePlan(input: string, options: RenameOptions): Promise<RenamePlan> {
  assertHostApp();
  return invoke("tool_rename_plan", { input, options });
}

export function toolRenameApply(input: string, options: RenameOptions): Promise<RenameApplyResult> {
  assertHostApp();
  return invoke("tool_rename_apply", { input, options });
}

export function toolRenameUndo(undo: string): Promise<RenameUndoResult> {
  assertHostApp();
  return invoke("tool_rename_undo", { undo });
}

export function toolXlsxTool(input: string, options: XlsxOptions): Promise<XlsxResult> {
  assertHostApp();
  return invoke("tool_xlsx_tool", { input, options });
}

export function toolOcrImages(input: string, format: "txt" | "md"): Promise<OcrToolResult> {
  assertHostApp();
  return invoke("tool_ocr_images", { input, format });
}

export function toolArchivePack(input: string): Promise<ArchiveResult> {
  assertHostApp();
  return invoke("tool_archive_pack", { input });
}

export function toolArchiveUnpack(input: string): Promise<ArchiveResult> {
  assertHostApp();
  return invoke("tool_archive_unpack", { input });
}

export function toolCryptoEncrypt(
  input: string,
  password: string,
): Promise<ArchiveResult> {
  assertHostApp();
  return invoke("tool_crypto_encrypt", { input, password });
}

export function toolCryptoDecrypt(
  input: string,
  password: string,
): Promise<ArchiveResult> {
  assertHostApp();
  return invoke("tool_crypto_decrypt", { input, password });
}

export function toolImageFormat(
  input: string,
  options: ImageFormatOptions,
): Promise<ImageFormatResult> {
  assertHostApp();
  return invoke("tool_image_format", { input, options });
}

export function toolPdfRender(
  input: string,
  scale: number,
  format: "jpg" | "png",
): Promise<PdfRenderResult> {
  assertHostApp();
  return invoke("tool_pdf_render", { input, scale, format });
}

export function toolPdfCompress(input: string, quality: number): Promise<PdfCompressResult> {
  assertHostApp();
  return invoke("tool_pdf_compress", { input, quality });
}

export function toolPdfMark(
  input: string,
  mode: "watermark" | "page",
  text: string,
  size: number,
): Promise<PdfMarkResult> {
  assertHostApp();
  return invoke("tool_pdf_mark", { input, mode, text, size });
}

export function toolTableDiff(
  left: string,
  right: string,
  options: TableDiffOptions,
): Promise<TableDiffResult> {
  assertHostApp();
  return invoke("tool_table_diff", { left, right, options });
}

export function toolDocDiff(left: string, right: string): Promise<DocDiffResult> {
  assertHostApp();
  return invoke("tool_doc_diff", { left, right });
}

export function toolFolderDiff(left: string, right: string): Promise<FolderDiffResult> {
  assertHostApp();
  return invoke("tool_folder_diff", { left, right });
}

export function toolSplitArchive(input: string, options: SplitOptions): Promise<SplitArchiveResult> {
  assertHostApp();
  return invoke("tool_split_archive", { input, options });
}

export function toolDateArchivePlan(
  input: string,
  options: DateArchiveOptions,
): Promise<DateArchivePlan> {
  assertHostApp();
  return invoke("tool_date_archive_plan", { input, options });
}

export function toolDateArchiveApply(
  input: string,
  options: DateArchiveOptions,
): Promise<DateArchiveApplyResult> {
  assertHostApp();
  return invoke("tool_date_archive_apply", { input, options });
}

export function toolDateArchiveUndo(undo: string): Promise<DateArchiveUndoResult> {
  assertHostApp();
  return invoke("tool_date_archive_undo", { undo });
}

export function toolQrBatch(input: string, options: QrBatchOptions): Promise<QrBatchResult> {
  assertHostApp();
  return invoke("tool_qr_batch", { input, options });
}

export function toolTextTool(input: string, options: TextOptions): Promise<TextResult> {
  assertHostApp();
  return invoke("tool_text_tool", { input, options });
}

export function toolPptText(input: string, options: PptTextOptions): Promise<PptTextResult> {
  assertHostApp();
  return invoke("tool_ppt_text", { input, options });
}

export function toolChartBuild(input: string, options: ChartOptions): Promise<ChartResult> {
  assertHostApp();
  return invoke("tool_chart_build", { input, options });
}

export function toolBigFiles(input: string, options: BigFilesOptions): Promise<BigFilesResult> {
  assertHostApp();
  return invoke("tool_big_files", { input, options });
}

export function toolCalendarIcs(input: string, options: CalendarOptions): Promise<CalendarResult> {
  assertHostApp();
  return invoke("tool_calendar_ics", { input, options });
}

export function toolImageMark(input: string, options: ImageMarkOptions): Promise<ImageMarkResult> {
  assertHostApp();
  return invoke("tool_image_mark", { input, options });
}

export function toolYysClickerStart(config: import("../types/ipc").YysClickerConfig): Promise<import("../types/ipc").YysClickerStatus> {
  assertHostApp();
  return invoke("tool_yys_clicker_start", { config });
}

export function toolYysClickerStop(): Promise<void> {
  assertHostApp();
  return invoke("tool_yys_clicker_stop");
}

export function toolYysClickerStatus(): Promise<import("../types/ipc").YysClickerStatus> {
  assertHostApp();
  return invoke("tool_yys_clicker_status");
}

export function toolYysClickerMousePosition(): Promise<[number, number]> {
  assertHostApp();
  return invoke("tool_yys_clicker_mouse_position");
}


export function scanFolder(root: string, label?: string): Promise<ScanReport> {
  assertHostApp();
  if (label) {
    return invoke("scan_folder", { root, label });
  }
  return invoke("scan_folder", { root });
}

export function startHost(input: {
  mode: string;
  root?: string;
  label?: string;
  port?: number;
  blurb?: string;
  password?: string;
}): Promise<HostInfo> {
  assertHostApp();
  const payload: { mode: string; root?: string; label?: string; port?: number; blurb?: string; password?: string } = {
    mode: input.mode,
  };
  if (input.root) {
    payload.root = input.root;
  }
  if (input.label) {
    payload.label = input.label;
  }
  if (input.port) {
    payload.port = input.port;
  }
  if (input.blurb) {
    payload.blurb = input.blurb;
  }
  if (input.password) {
    payload.password = input.password;
  }
  return invoke("start_host", payload);
}

export function stopHost(): Promise<void> {
  assertHostApp();
  return invoke("stop_host");
}

export function hostStatus(): Promise<HostInfo | null> {
  assertHostApp();
  return invoke("host_status");
}

export function listPlaza(): Promise<PlazaSnapshot> {
  assertHostApp();
  return invoke("list_plaza");
}

export function traffic(): Promise<TrafficSnapshot> {
  assertHostApp();
  return invoke("traffic");
}

export function routeStatus(): Promise<RouteStatus> {
  assertHostApp();
  return invoke("route_status");
}

export function helperStatus(): Promise<HelperStatus> {
  assertHostApp();
  return invoke("helper_status");
}

export function helperSet(
  enabled: boolean,
  limitBps?: number,
  listenPort?: number | null,
): Promise<HelperStatus> {
  assertHostApp();
  return invoke("helper_set", {
    enabled,
    limitBps: limitBps ?? null,
    listenPort: listenPort ?? null,
  });
}

export function helperList(exclude?: string): Promise<HelperOffer[]> {
  assertHostApp();
  return invoke("helper_list", { exclude: exclude ?? null });
}

export function useHelper(helperId: string): Promise<StageInfo> {
  assertHostApp();
  return invoke("use_helper", { helperId });
}

export function talkSnapshot(): Promise<TalkSnapshot> {
  assertHostApp();
  return invoke("talk_snapshot");
}

export function talkSend(text: string, name: string): Promise<TalkSnapshot> {
  assertHostApp();
  return invoke("talk_send", { text, name });
}

export function openDiscovered(endpointId: string, title: string, password?: string): Promise<StageInfo> {
  assertHostApp();
  return invoke("open_discovered", { endpointId, title, password: password ?? "" });
}

export function openGuest(shareCode: string, password?: string): Promise<StageInfo> {
  assertHostApp();
  return invoke("open_guest", { shareCode, password: password ?? "" });
}

export function openPreview(url: string, title: string): Promise<StageInfo> {
  assertHostApp();
  return invoke("open_preview", { url, title });
}

export function placeStage(bounds: { x: number; y: number; width: number; height: number }): Promise<void> {
  assertHostApp();
  return invoke("place_stage_bounds", bounds);
}

export function closeStage(): Promise<void> {
  assertHostApp();
  return invoke("close_stage");
}

/** Android only: pending StageActivity user-back dismiss label, or null. */
export function takeAndroidStageDismiss(): Promise<string | null> {
  assertHostApp();
  return invoke<string | null>("take_android_stage_dismiss");
}

export async function downloadsList(): Promise<DownloadRecord[]> {
  if (!isTauri()) return [];
  return await invoke<DownloadRecord[]>("downloads_list");
}

export function downloadPause(id: string): Promise<void> {
  assertHostApp();
  return invoke("download_pause", { id });
}
export function downloadResume(id: string): Promise<void> {
  assertHostApp();
  return invoke("download_resume", { id });
}
export function downloadCancel(id: string): Promise<void> {
  assertHostApp();
  return invoke("download_cancel", { id });
}
export function downloadRemove(id: string, deleteFile = false): Promise<void> {
  assertHostApp();
  return invoke("download_remove", { id, deleteFile });
}
export function downloadClearFinished(): Promise<number> {
  assertHostApp();
  return invoke("download_clear_finished");
}
export function downloadOpenFile(path: string): Promise<void> {
  assertHostApp();
  return invoke("download_open_file", { path });
}
export function downloadRevealFile(path: string): Promise<void> {
  assertHostApp();
  return invoke("download_reveal_file", { path });
}
export function onDownloadState(handler: (record: DownloadRecord & { removed?: boolean }) => void): Promise<UnlistenFn> {
  return listen<DownloadRecord & { removed?: boolean }>("download-state", (e) => handler(e.payload));
}
