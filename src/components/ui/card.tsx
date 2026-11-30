import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn("surface-panel px-5 py-5 sm:px-6 sm:py-6", className)}
      {...props}
    />
  );
}
