import type { ReactNode } from 'react';
import { cn } from 'cn';

export type BadgeTone =
  'positive' | 'warning' | 'negative' | 'neutral' | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  positive:
    'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  warning:
    'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  negative: 'border-destructive/40 bg-destructive/10 text-destructive',
  neutral: 'border-border bg-muted text-muted-foreground',
  info: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400',
};

interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center border px-1.5 py-0.5 text-[11px] leading-none capitalize',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
