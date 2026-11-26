import { useTranslation } from "react-i18next";
import { AlertTriangle, RefreshCw, Save, X } from "lucide-react";

export interface ConflictDiffRow {
  label: string;
  localValue: string;
  serverValue: string;
  changed: boolean;
}

export interface ConflictResolverModalProps {
  title: string;
  entityName: string;
  localVersion: number;
  serverVersion: number;
  rows: ConflictDiffRow[];
  busy?: boolean;
  onReloadServer: () => void;
  onForceSave: () => void;
  onClose: () => void;
}

/**
 * Computes field-level diff rows between a local draft object and the latest server record.
 * Used on HTTP 409 conflicts in MapWorkspace, LayerDetailPage, and LayerSettingsDrawer.
 */
export function buildConflictDiff(
  localRecord: Record<string, unknown>,
  serverRecord: Record<string, unknown>,
  labels?: Record<string, string>,
): ConflictDiffRow[] {
  const keys = [...new Set([...Object.keys(localRecord), ...Object.keys(serverRecord)])].sort();
  return keys.map((key) => {
    const localRaw = localRecord[key];
    const serverRaw = serverRecord[key];
    const fmt = (v: unknown) => {
      if (v === undefined || v === null || v === "") return "—";
      if (typeof v === "object") return JSON.stringify(v);
      return String(v);
    };
    const localValue = fmt(localRaw);
    const serverValue = fmt(serverRaw);
    return {
      label: labels?.[key] ?? key,
      localValue,
      serverValue,
      changed: localValue !== serverValue,
    };
  });
}

export default function ConflictResolverModal({
  title,
  entityName,
  localVersion,
  serverVersion,
  rows,
  busy = false,
  onReloadServer,
  onForceSave,
  onClose,
}: ConflictResolverModalProps) {
  const { t } = useTranslation();
  const changedRows = rows.filter((r) => r.changed);
  const displayRows = changedRows.length > 0 ? changedRows : rows;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="conflict-resolver-modal"
      className="gis-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="solid-panel flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[4px] border border-line-strong bg-surface-raised">
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[2px] bg-warn-subtle text-warn">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-ink">{title}</h2>
              <p className="mt-0.5 text-sm text-ink-muted">
                {t("layers.conflict.subtitle", {
                  name: entityName,
                  localVersion,
                  serverVersion,
                })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("admin.close")}
            className="flex size-7 shrink-0 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <p className="rounded-[4px] border border-line bg-surface px-3 py-2 text-sm text-ink-muted">
            {t("layers.conflict.explanation")}
          </p>

          <div className="space-y-2">
            <div className="hidden sm:grid sm:grid-cols-3 gap-2 px-3 text-sm font-bold text-ink-muted">
              <span>{t("layers.conflict.field")}</span>
              <span>{t("layers.conflict.localDraft")}</span>
              <span>{t("layers.conflict.serverLatest")}</span>
            </div>

            <div className="divide-y divide-line rounded-[4px] border border-line-strong bg-surface overflow-hidden">
              {displayRows.map((row) => (
                <div
                  key={row.label}
                  className={`grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-2 px-3 py-2.5 text-sm ${
                    row.changed ? "bg-warn-subtle/20" : ""
                  }`}
                >
                  <div className="font-bold text-ink break-words">{row.label}</div>
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-ink-muted sm:hidden">
                      {t("layers.conflict.localDraft")}
                    </span>
                    <span className="block break-all rounded-[2px] bg-surface-elevated px-2 py-1 font-mono text-sm text-ink">
                      {row.localValue}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-ink-muted sm:hidden">
                      {t("layers.conflict.serverLatest")}
                    </span>
                    <span className="block break-all rounded-[2px] bg-surface-elevated px-2 py-1 font-mono text-sm text-primary">
                      {row.serverValue}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-line bg-surface px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface disabled:opacity-50"
          >
            {t("admin.cancel")}
          </button>
          <button
            type="button"
            data-testid="conflict-reload"
            onClick={onReloadServer}
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface disabled:opacity-50"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {t("layers.conflict.reloadServer")}
          </button>
          <button
            type="button"
            data-testid="conflict-force-save"
            onClick={onForceSave}
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-primary px-3.5 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover disabled:opacity-50"
          >
            <Save className="size-4" aria-hidden="true" />
            {t("layers.conflict.forceSave")}
          </button>
        </div>
      </div>
    </div>
  );
}
