export type ThemeId = "image" | "music" | "video" | "novel" | "document";

export type StallChoice = ThemeId | "site" | "app";

export type AppPlatform = "android" | "desktop" | "browser";

export type PickedFolder = {
  path: string;
  label: string;
  snapshot: boolean;
};

export type ScanReport = {
  root: string;
  folderName: string;
  hasIndex: boolean;
  truncated: boolean;
  counts: Record<ThemeId | "other", number>;
};

export type HostInfo = {
  shareCode: string;
  endpointId: string;
  localUrl: string;
  root: string;
  relayReady: boolean;
  modeLabel: string;
  locked: boolean;
};

export type StageInfo = {
  label: string;
  title: string;
  kind: "preview" | "guest";
  endpointId?: string | null;
};

export type GuestInfo = StageInfo;

export type PlazaStall = {
  endpointId: string;
  title: string;
  label: string;
  blurb: string;
  locked: boolean;
};

export type PlazaSnapshot = {
  stalls: PlazaStall[];
  neighbors: number;
};

export type PathTrustValue =
  | string
  | {
      kind?: string | null;
      helper?: string | null;
      guest?: string | null;
      host?: string | null;
      session?: string | null;
    }
  | null;

export type TrafficSnapshot = {
  sent: number;
  received: number;
  pathTrust?: PathTrustValue;
  digestVerified?: boolean | null;
  retryCount?: number | null;
  degraded?: boolean | null;
};

export type RouteStatus = {
  relayOnly: boolean;
  viaHelper: boolean;
  helperOffers: number;
  pathLabel?: string | null;
  pathTrust?: PathTrustValue;
  digestVerified?: boolean | null;
  retryCount?: number | null;
  degraded?: boolean | null;
};

export type HelperOffer = {
  endpointId: string;
  limitBps: number;
  load: number;
  rttMs?: number | null;
  direct: boolean;
  relay: boolean;
  usable: boolean;
  note: string;
};

export type HelperStatus = {
  enabled: boolean;
  limitBps: number;
  active: number;
  offers: number;
  viaHelper: boolean;
  capable: boolean;
  reachNote: string;
  netdebugPath?: string;
  listenPort?: number | null;
  boundPorts?: number[];
  publicDialAddrs: string[];
  portNote?: string;
  pathTrust?: PathTrustValue;
  digestVerified?: boolean | null;
  retryCount?: number | null;
  degraded?: boolean | null;
};

export type ScreenshotEntry = {
  name: string;
  path: string;
  time?: string | null;
  order: number;
  ocrText?: string;
  ocrError?: string;
};

export type OcrItem = {
  path: string;
  text: string;
  error?: string | null;
};

export type OcrBatch = {
  items: OcrItem[];
  engine: string;
};

export type ScreenshotPlan = {
  input: string;
  count: number;
  byTime: boolean;
  note: string;
  entries: ScreenshotEntry[];
};

export type BuildResult = {
  output: string;
  count: number;
  pages: number;
};

export type ConvertOutput = {
  name: string;
  output: string;
};

export type ConvertResult = {
  outputs: ConvertOutput[];
  count: number;
  pages: number;
};

export type ConvertDirection = "pdf-to-word" | "word-to-pdf";

export type AuditIssueKind = "gps" | "exif" | "xmpIptc" | "largeFile" | "sensitiveName" | "readError";
export type AuditSeverity = "warning" | "info";
export type AuditIssue = { kind: AuditIssueKind; severity: AuditSeverity; path: string; detail: string };
export type AuditFileReport = { relativePath: string; bytes: number; issues: AuditIssue[] };
export type AuditScan = {
  root: string;
  label: string;
  fileCount: number;
  totalBytes: number;
  warningCount: number;
  errorCount: number;
  files: AuditFileReport[];
  truncated: boolean;
};
export type AuditCleanResult = {
  output: string;
  manifest: string;
  fileCount: number;
  sanitizedCount: number;
  totalBytes: number;
  digest: string;
};
export type AuditVerifyIssue = {
  path: string;
  status: "missing" | "changed" | "extra";
  expected: string | null;
  actual: string | null;
};
export type AuditVerifyResult = {
  manifest: string;
  root: string;
  expectedCount: number;
  verifiedCount: number;
  missingCount: number;
  changedCount: number;
  extraCount: number;
  digest: string;
  issues: AuditVerifyIssue[];
};

export type PreflightIssueKind =
  | "junk"
  | "emptyDir"
  | "unsafeName"
  | "largeFile"
  | "sensitiveName"
  | "exif"
  | "gps"
  | "xmpIptc"
  | "readError";
export type PreflightIssue = {
  kind: PreflightIssueKind;
  severity: "warning" | "info";
  path: string;
  detail: string;
  fixable: boolean;
  suggested: string | null;
};
export type PreflightScan = {
  root: string;
  label: string;
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
  issueCount: number;
  fixableCount: number;
  junkCount: number;
  junkBytes: number;
  emptyDirCount: number;
  unsafeNameCount: number;
  largeFileCount: number;
  sensitiveCount: number;
  metadataCount: number;
  issues: PreflightIssue[];
  truncated: boolean;
};
export type PreflightCleanResult = {
  movedJunk: number;
  removedEmptyDirs: number;
  renamed: number;
  trash: string;
  errors: string[];
};

export type SimilarFile = {
  path: string;
  bytes: number;
  width: number;
  height: number;
};
export type SimilarGroup = {
  key: string;
  wastedBytes: number;
  files: SimilarFile[];
};
export type SimilarScan = {
  root: string;
  label: string;
  scanned: number;
  skipped: number;
  groupCount: number;
  similarCount: number;
  wastedBytes: number;
  groups: SimilarGroup[];
  truncated: boolean;
};
export type SimilarRemoveResult = {
  moved: number;
  trash: string;
  files: string[];
  errors: string[];
};

export type MetadataCleanResult = {
  output: string;
  scanned: number;
  cleaned: number;
  copied: number;
  failed: number;
  beforeBytes: number;
  afterBytes: number;
  truncated: boolean;
  errors: string[];
};

export type DedupeGroup = {
  digest: string;
  size: number;
  wastedBytes: number;
  files: string[];
};
export type DedupeScan = {
  root: string;
  label: string;
  fileCount: number;
  groupCount: number;
  duplicateCount: number;
  wastedBytes: number;
  groups: DedupeGroup[];
  truncated: boolean;
};
export type DedupeRemoveResult = {
  moved: number;
  trash: string;
  files: string[];
  errors: string[];
};

export type FolderIndexResult = {
  output: string;
  count: number;
  truncated: boolean;
};

export type ImageShrinkResult = {
  output: string;
  scanned: number;
  shrunk: number;
  copied: number;
  failed: number;
  beforeBytes: number;
  afterBytes: number;
  truncated: boolean;
  errors: string[];
};

export type PdfMergeResult = {
  output: string;
  pages: number;
  inputs: number;
};

export type PdfSplitOutput = {
  name: string;
  output: string;
  pages: number;
};

export type PdfSplitResult = {
  output: string;
  outputs: PdfSplitOutput[];
  pages: number;
};

export type PdfImagesResult = {
  output: string;
  pages: number;
  skipped: number;
  errors: string[];
};

export type PdfOrganizeResult = {
  output: string;
  pages: number;
  sourcePages: number;
};

export type CsvMode = "normalize" | "merge" | "split" | "dedupe";

export type CsvOptions = {
  mode: CsvMode;
  encoding: "auto" | "utf-8" | "gbk";
  rows: number;
};

export type CsvOutput = {
  name: string;
  output: string;
  rows: number;
};

export type CsvResult = {
  output: string;
  outputs: CsvOutput[];
  rows: number;
  files: number;
  errors: string[];
};

export type DocTextOutput = {
  name: string;
  output: string;
  chars: number;
  pages: number;
};

export type DocTextResult = {
  output: string;
  outputs: DocTextOutput[];
  count: number;
  pages: number;
  chars: number;
  skipped: number;
  truncated: boolean;
  errors: string[];
};

export type DocMetaResult = {
  output: string;
  scanned: number;
  cleaned: number;
  copied: number;
  failed: number;
  errors: string[];
};

export type RenameOptions = {
  prefix: string;
  suffix: string;
  find: string;
  replace: string;
  sequence: boolean;
  start: number;
  padding: number;
};

export type RenamePlanItem = {
  from: string;
  to: string;
  oldName: string;
  newName: string;
  conflict: boolean;
};

export type RenamePlan = {
  root: string;
  items: RenamePlanItem[];
  conflicts: number;
  changed: number;
};

export type RenameApplyResult = {
  undo: string;
  renamed: number;
  items: RenamePlanItem[];
};

export type RenameUndoResult = {
  restored: number;
};

export type TalkLine = {
  id: string;
  senderId: string;
  name: string;
  text: string;
  mine: boolean;
};

export type TalkSnapshot = {
  lines: TalkLine[];
};
