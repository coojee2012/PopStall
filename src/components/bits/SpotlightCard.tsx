import {
  useEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { cn } from "../../lib/utils";

/**
 * Adapted from React Bits Spotlight Card (TS + Tailwind).
 * Source: https://reactbits.dev/components/spotlight-card — MIT + Commons Clause.
 * Simplified: no ambient RAF loop; pointer-driven radial light only.
 */
export function SpotlightCard({
  children,
  className,
  style,
  spotlightColor = "rgba(180, 83, 9, 0.22)",
  size = 220,
  ...rest
}: {
  children: ReactNode;
  spotlightColor?: string;
  size?: number;
} & HTMLAttributes<HTMLDivElement>) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const glow = glowRef.current;
    if (!glow) return;
    glow.style.opacity = "0";
  }, []);

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (reduce) return;
    const root = rootRef.current;
    const glow = glowRef.current;
    if (!root || !glow) return;
    const rect = root.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    glow.style.opacity = "1";
    glow.style.background = `radial-gradient(${size}px circle at ${x}px ${y}px, ${spotlightColor}, transparent 70%)`;
  };

  const onLeave = () => {
    const glow = glowRef.current;
    if (glow) glow.style.opacity = "0";
  };

  return (
    <div
      {...rest}
      className={cn("spotlight-card relative isolate overflow-hidden", className)}
      onPointerLeave={onLeave}
      onPointerMove={onMove}
      ref={rootRef}
      style={style}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-300"
        ref={glowRef}
        style={{ opacity: 0 } satisfies CSSProperties}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

export default SpotlightCard;
