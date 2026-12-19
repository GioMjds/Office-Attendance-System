import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** Bordered create/edit panel used by the admin pages. */
export function FormPanel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">{title}</h2>
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        )}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}
