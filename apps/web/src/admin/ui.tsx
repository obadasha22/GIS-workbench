import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";

// Small building blocks shared by the back-office pages.

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium text-ink-muted">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-ink focus:border-primary focus:outline-none disabled:opacity-60";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "plain" | "danger";
};
export function Button({ tone = "plain", className = "", ...props }: ButtonProps) {
  const tones = {
    primary: "bg-primary text-white hover:bg-primary-strong",
    plain: "border border-line bg-surface-elevated text-ink hover:bg-surface",
    danger:
      "border border-red-300 bg-surface-elevated text-red-700 hover:bg-red-50 dark:text-red-300",
  };
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${tones[tone]} ${className}`}
      {...props}
    />
  );
}

const statusTones: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  in_review: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  published: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  active: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  under_offer: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  approved: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  accepted: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  open: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  rejected: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
  suspended: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
};
export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-block shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
        statusTones[status] ?? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
      }`}
    >
      {t(`admin.status.${status}`)}
    </span>
  );
}

/** A message under a form: an error from the data layer, or a saved notice. */
export function FormMessage({ tone, children }: { tone: "error" | "ok"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg px-3 py-2 text-xs ${
        tone === "error"
          ? "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-200"
          : "bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-200"
      }`}
    >
      {children}
    </p>
  );
}
