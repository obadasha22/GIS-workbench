import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from "lucide-react";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "warning" | "info";
  message: string;
}

interface ToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export default function ToastContainer({ toasts, onDismiss }: ToastProps) {
  return (
    <div
      aria-live="polite"
      // `gis-above-sheet` keeps the toasts clear of the phone sheet (see map/workspace.css).
      className="gis-above-sheet pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: string) => void }) {
  const { t } = useTranslation();

  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, 4500);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const icons = {
    success: <CheckCircle2 className="size-4 text-ok shrink-0" />,
    error: <AlertCircle className="size-4 text-danger shrink-0" />,
    warning: <AlertTriangle className="size-4 text-warn shrink-0" />,
    info: <Info className="size-4 text-primary shrink-0" />,
  };

  const bgStyles = {
    success: "border-ok/40 bg-surface-raised text-ink",
    error: "border-danger/40 bg-surface-raised text-ink",
    warning: "border-warn/40 bg-surface-raised text-ink",
    info: "border-primary/40 bg-surface-raised text-ink",
  };

  return (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex items-center gap-3 rounded-[4px] border border-s-[3px] px-4 py-2.5 shadow-sm dark:shadow-none transition-all animate-in fade-in slide-in-from-bottom-3 duration-200 max-w-md ${
        bgStyles[toast.type]
      }`}
    >
      {icons[toast.type]}
      <p className="text-sm font-medium leading-snug">{toast.message}</p>
      <button
        type="button"
        aria-label={t("tools.dismiss")}
        onClick={() => onDismiss(toast.id)}
        className="ms-2 text-ink-faint transition-colors hover:text-ink"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
