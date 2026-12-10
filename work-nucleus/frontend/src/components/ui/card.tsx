import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// v2 card — see design-system-v2/CLAUDE.md §4 (Cards).
// `variant` selects the surface treatment; `accent` renders the v2 gradient
// stripe at the top (used by KPI cards).
const cardVariants = cva(
  "rounded-xl text-card-foreground transition-all duration-200",
  {
    variants: {
      variant: {
        default: "border border-slate-200/60 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900",
        sunken: "border border-slate-200/60 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60",
        highlighted:
          "border border-emerald-700 bg-white dark:border-emerald-600 dark:bg-slate-900 shadow-[0_0_0_1px_var(--color-emerald-700),var(--shadow-xl)]",
        glass:
          "border border-white/60 bg-white/80 dark:border-slate-800/80 dark:bg-slate-900/80 backdrop-blur-md backdrop-saturate-150",
        dark:
          "border border-slate-700/50 bg-slate-800/50 text-white",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

// Semantic Evergreen keys. Legacy `indigo` / `cyan` stay valid for pages not yet
// migrated (PR 2 / PR 3+) and resolve to Evergreen equivalents. `purple` is AI-only.
const accentMap = {
  primary: "from-emerald-600 to-emerald-700",
  forest: "from-forest-900 to-forest-900",
  teal: "from-teal-600 to-teal-700",
  emerald: "from-emerald-500 to-emerald-600",
  amber: "from-amber-500 to-amber-600",
  red: "from-red-500 to-red-600",
  purple: "from-purple-500 to-purple-600",
  /** @deprecated use `primary` */
  indigo: "from-emerald-600 to-emerald-700",
  /** @deprecated use `teal` */
  cyan: "from-teal-600 to-teal-700",
} as const;

export interface CardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {
  accent?: keyof typeof accentMap;
}

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant, accent, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(cardVariants({ variant }), accent && "overflow-hidden", className)}
      {...props}
    >
      {accent ? (
        <div className={cn("h-0.5 bg-gradient-to-r", accentMap[accent])} />
      ) : null}
      {children}
    </div>
  )
);
Card.displayName = "Card";

const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("flex flex-col space-y-1.5 p-5 pb-3", className)} {...props} />
  )
);
CardHeader.displayName = "CardHeader";

const CardTitle = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h3
      ref={ref}
      className={cn("text-base font-semibold leading-none tracking-tight text-slate-900 dark:text-slate-100", className)}
      {...props}
    />
  )
);
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p ref={ref} className={cn("text-sm text-slate-500 dark:text-slate-400", className)} {...props} />
  )
);
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("p-5 pt-0", className)} {...props} />
  )
);
CardContent.displayName = "CardContent";

const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("flex items-center p-5 pt-0", className)} {...props} />
  )
);
CardFooter.displayName = "CardFooter";

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent, cardVariants };
