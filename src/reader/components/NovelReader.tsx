import { useEffect, useRef, type ReactNode } from "react";

import { t } from "../i18n";
import { displayName } from "../lib/catalog";
import { cn } from "../../lib/utils";
import { articleStyle } from "../paper";
import { useReader } from "../store";

export function NovelArticle() {
  const readStatus = useReader((state) => state.readStatus);
  const readError = useReader((state) => state.readError);
  const text = useReader((state) => state.text);
  const nodes = useReader((state) => state.nodes);
  const pages = useReader((state) => state.pages);
  const fontSize = useReader((state) => state.fontSize);
  const paper = useReader((state) => state.paper);
  const openItem = useReader((state) => state.openItem);

  let body: ReactNode;
  if (readStatus === "error") {
    body = <p className="text-ember-dark">{readError ?? text}</p>;
  } else if (readStatus === "idle") {
    body = <p className="opacity-70">{t("选一个章节。")}</p>;
  } else if (readStatus === "loading") {
    body = <p className="opacity-70">{t("正在翻开…")}</p>;
  } else if (pages.length > 0) {
    body = <p className="whitespace-pre-wrap break-words">{text}</p>;
  } else {
    body = (
      <div className="space-y-3 [&_a]:text-ember [&_a]:underline [&_h2]:mt-5 [&_h2]:text-[1.05em] [&_h3]:mt-4 [&_li]:ml-5 [&_li]:list-disc [&_p]:my-3 [&_pre]:my-3 [&_pre]:whitespace-pre-wrap [&_pre]:break-words">
        {nodes}
      </div>
    );
  }

  return (
    <article
      className={cn(
        "reader-article reader-measure mx-auto w-full max-w-[22em] font-serif",
        "break-words",
      )}
      style={articleStyle(paper, fontSize)}
    >
      <h1 className="sr-only">{openItem ? displayName(openItem.title, 40) : t("小说")}</h1>
      {body}
    </article>
  );
}

export function NovelReader() {
  const pageIndex = useReader((state) => state.pageIndex);
  const openItem = useReader((state) => state.openItem);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pageIndex, openItem?.path]);

  return (
    <div
      className="plaza-scroll h-full overflow-y-auto overscroll-y-contain px-4 pb-44 pt-4"
      ref={scroller}
    >
      <NovelArticle />
    </div>
  );
}
