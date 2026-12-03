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
