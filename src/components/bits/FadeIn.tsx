import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";

import { cn } from "../../lib/utils";

/**
 * Lightweight Fade Content inspired by React Bits FadeContent.
 * Source concept: https://reactbits.dev/animations/fade-content
 * Uses IntersectionObserver + CSS — no GSAP.
 */
export function FadeIn({
  children,
  className,
  delayMs = 0,
  blur = true,
  as: Tag = "div",
  ...rest
}: {
  children: ReactNode;
  delayMs?: number;
  blur?: boolean;
  as?: "div" | "li" | "article" | "section";
} & HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (reduce) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduce]);

  return (
    <Tag
      {...rest}
      className={cn(
        "will-change-[opacity,transform,filter] transition-[opacity,transform,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]",
        visible ? "translate-y-0 opacity-100 blur-0" : cn("translate-y-3 opacity-0", blur && "blur-[6px]"),
        className,
      )}
      ref={ref as never}
      style={{ transitionDelay: reduce ? undefined : `${delayMs}ms`, ...rest.style }}
    >
      {children}
    </Tag>
  );
}

export default FadeIn;
