import { useEffect, type ReactNode } from "react";

import { t } from "./i18n";
import { paperStyle } from "./paper";
import { useReader } from "./store";
import { CatalogPane } from "./components/CatalogPane";
import { MediaWorkspace } from "./components/MediaWorkspace";
import { NovelPager } from "./components/NovelPager";
import { NovelReader } from "./components/NovelReader";
import { ReaderDetail } from "./components/ReaderDetail";
import { ReaderTopBar } from "./components/ReaderTopBar";
import { SettingsBar } from "./components/SettingsBar";
import { TocDrawer } from "./components/TocDrawer";

export default function App() {
  const theme = useReader((state) => state.theme);
  const catalogStatus = useReader((state) => state.catalogStatus);
  const catalogError = useReader((state) => state.catalogError);
  const shown = useReader((state) => state.shown);
  const paper = useReader((state) => state.paper);
  const bootstrap = useReader((state) => state.bootstrap);
  const downloadNotice = useReader((state) => state.downloadNotice);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    document.body.dataset.paper = paper;
  }, [paper]);

  let content: ReactNode = null;
  if (catalogStatus === "loading") {
    content = (
      <div className="flex h-full items-center justify-center text-sm opacity-70">
        {t("正在翻开…")}
      </div>
    );
  } else if (catalogStatus === "error") {
    content = (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-ember-dark">
        {catalogError ?? t("目录没有打开。")}
      </div>
    );
  } else if (shown.length === 0) {
    content = (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm opacity-70">
        {catalogError ?? t("这个主题里还没有可以展示的文件。")}
      </div>
    );
  } else if (theme === "novel") {
    content = (
      <>
        <ReaderTopBar />
        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-[19rem] shrink-0 border-r md:block">
            <CatalogPane />
          </aside>
          <section className="hidden min-h-0 flex-1 md:block">
            <ReaderDetail />
          </section>
          <section className="min-h-0 flex-1 md:hidden">
            <NovelReader />
          </section>
        </div>
        <NovelPager />
        <TocDrawer />
        <SettingsBar />
      </>
    );
  } else {
    content = <MediaWorkspace />;
  }

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      data-paper={paper}
      style={paperStyle(paper)}
    >
      {content}
      {downloadNotice ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6">
          <div className="rounded-full border border-line/80 bg-paper/95 px-4 py-2 text-[12px] text-ink shadow-lg backdrop-blur">
            {downloadNotice}
          </div>
        </div>
      ) : null}
    </div>
  );
}
