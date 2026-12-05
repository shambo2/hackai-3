import type { CSSProperties } from "react";
import { cn } from "./cn";

export interface SkeletonProps {
  className?: string;
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  shape?: "rect" | "text" | "circle" | "pill";
}

/** Loading placeholder. Decorative; pair with aria-busy on the container. */
export function Skeleton({ className, width, height, shape = "rect" }: SkeletonProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "skeleton block",
        shape === "circle" && "rounded-full",
        shape === "pill" && "rounded-full",
        shape === "text" && "h-[0.9em] rounded-xs",
        shape === "rect" && "rounded-md",
        className,
      )}
      style={{ width, height }}
    />
  );
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden className={cn("flex flex-col gap-2.5", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} shape="text" width={i === lines - 1 ? "62%" : "100%"} />
      ))}
    </span>
  );
}
