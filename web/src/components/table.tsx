import type { ComponentProps } from 'react';
import { cn } from 'cn';

export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="overflow-x-auto border border-border">
      <table className={cn('w-full text-left text-xs', className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      className={cn(
        'border-b border-border px-3 py-2 font-medium whitespace-nowrap text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: ComponentProps<'td'>) {
  return (
    <td
      className={cn(
        'border-b border-border/60 px-3 py-2 align-middle',
        className,
      )}
      {...props}
    />
  );
}
