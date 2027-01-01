"use client";

import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface QuestEdgeLogoProps {
  variant?: "full" | "icon";
  /** When set, pre-mounts both icon and wordmark for instant collapse/expand transitions. */
  collapsed?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  href?: string;
  priority?: boolean;
}

const sizeConfig = {
  full: {
    sm: { height: 26, width: 104 },
    md: { height: 34, width: 136 },
    lg: { height: 42, width: 168 },
    xl: { height: 52, width: 208 },
  },
  icon: {
    sm: { height: 28, width: 28 },
    md: { height: 34, width: 34 },
    lg: { height: 42, width: 42 },
    xl: { height: 50, width: 50 },
  },
};

export function QuestEdgeLogo({
  variant = "full",
  collapsed,
  size = "md",
  className,
  href,
  priority = false,
}: QuestEdgeLogoProps) {
  const isCollapsible = collapsed !== undefined;
  const isCollapsed = Boolean(collapsed);
  const iconDims = sizeConfig.icon[size];
  const fullDims = sizeConfig.full[size];

  const isFull = variant === "full";
  const { height, width } = sizeConfig[variant][size];

  const renderWordmark = (
    dims: { width: number; height: number },
    altText: string,
    eagerLoad: boolean,
    preload: boolean,
  ) => (
    <Image
      src="/logo.png"
      alt={altText}
      width={dims.width}
      height={dims.height}
      priority={preload}
      loading={preload ? undefined : eagerLoad ? "eager" : undefined}
      unoptimized
      className="object-contain"
      style={{ width: dims.width, height: dims.height }}
    />
  );

  const content = isCollapsible ? (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden select-none transition-[width] duration-200 ease-out",
        className,
      )}
      style={{
        width: isCollapsed ? iconDims.width : fullDims.width,
        height: fullDims.height,
      }}
    >
      <Image
        src="/icon-512.png"
        alt={isCollapsed ? "QuestEdge" : ""}
        aria-hidden={!isCollapsed}
        width={iconDims.width}
        height={iconDims.height}
        priority={priority}
        loading={priority ? undefined : "eager"}
        unoptimized
        className={cn(
          "absolute left-0 top-0 object-contain transition-opacity duration-150 ease-out",
          isCollapsed ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        style={{ width: iconDims.width, height: iconDims.height }}
      />
      <div
        aria-hidden={isCollapsed}
        className={cn(
          "absolute left-0 top-0 transition-opacity duration-150 ease-out",
          isCollapsed ? "pointer-events-none opacity-0" : "opacity-100",
        )}
        style={{ width: fullDims.width, height: fullDims.height }}
      >
        {renderWordmark(
          fullDims,
          isCollapsed ? "" : "QuestEdge",
          true,
          false,
        )}
      </div>
    </div>
  ) : (
    <div className={cn("inline-flex items-center shrink-0 select-none", className)}>
      {isFull ? (
        renderWordmark({ width, height }, "QuestEdge", false, priority)
      ) : (
        <Image
          src="/icon-512.png"
          alt="QuestEdge"
          width={width}
          height={height}
          priority={priority}
          unoptimized
          className="object-contain"
          style={{ width, height }}
        />
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex items-center focus-visible:outline-emerald-600 group">
        {content}
      </Link>
    );
  }

  return content;
}
