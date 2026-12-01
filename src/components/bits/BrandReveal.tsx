import { useEffect, useMemo, useState } from "react";
import { cn } from "../../lib/utils";

/**
 * Lightweight letter reveal inspired by React Bits / Vue Bits text animations.
 * No GSAP Club plugins — CSS stagger only.
 */
export function BrandReveal({
  text,
  className,
  delayMs = 40,
  onComplete,
}: {
  text: string;
  className?: string;
  delayMs?: number;
  onComplete?: () => void;
}) {
  const chars = useMemo(() => Array.from(text), [text]);
  const [ready, setReady] = useState(false);
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setReady(true));
    const total = reduce ? 0 : chars.length * delayMs + 700;
    const done = window.setTimeout(() => onComplete?.(), total);
    return () => {
      window.cancelAnimationFrame(id);
      window.clearTimeout(done);
    };
  }, [chars.length, delayMs, onComplete, reduce]);

  return (
    <span className={cn("inline-flex flex-wrap justify-center", className)} aria-label={text}>
      {chars.map((ch, index) => (
        <span
          key={`${ch}-${index}`}
          aria-hidden
          className={cn(
            "inline-block whitespace-pre will-change-[transform,opacity,filter]",
            ready ? "brand-reveal-in" : "opacity-0",
          )}
          style={
            reduce
              ? undefined
              : {
                  animationDelay: `${index * delayMs}ms`,
                }
          }
        >
          {ch === " " ? "\u00A0" : ch}
        </span>
      ))}
    </span>
  );
}
