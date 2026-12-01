import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

export function DemoWarning({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border-2 border-amber-800 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950">
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
      <p className="min-w-0">
        <strong>Varning:</strong> {children}
      </p>
    </div>
  );
}
