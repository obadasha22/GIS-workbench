import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";

// Small building blocks shared by the back-office pages.

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-bold text-ink-muted">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-base font-medium text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none disabled:opacity-60";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "plain" | "danger";
};
export function Button({ tone = "plain", className = "", ...props }: ButtonProps) {
  const tones = {
    primary: "bg-primary text-on-primary hover:bg-primary-hover",
    plain: "border border-line bg-surface-elevated text-ink hover:bg-surface",
    danger: "border border-danger bg-surface-elevated text-danger hover:bg-danger-subtle",
  };
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-[15px] font-bold transition-colors disabled:pointer-events-none disabled:opacity-50 ${tones[tone]} ${className}`}
      {...props}
    />
  );
}

const statusTones: Record<string, string> = {
  draft: "bg-surface text-ink-muted border border-line",
  in_review: "bg-warn-subtle text-warn",
  published: "bg-ok-subtle text-ok",
  active: "bg-ok-subtle text-ok",
  under_offer: "bg-gold-subtle text-gold-ink",
  pending: "bg-warn-subtle text-warn",
  approved: "bg-ok-subtle text-ok",
  accepted: "bg-ok-subtle text-ok",
  open: "bg-gold-subtle text-gold-ink",
  rejected: "bg-danger-subtle text-danger",
  changes_requested: "bg-warn-subtle text-warn",
  suspended: "bg-danger-subtle text-danger",
};
export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-block shrink-0 rounded-full px-2.5 py-0.5 text-sm font-bold ${
        statusTones[status] ?? "bg-surface text-ink-muted"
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
      className={`rounded-lg px-3.5 py-2.5 text-sm font-medium ${
        tone === "error" ? "bg-danger-subtle text-danger" : "bg-ok-subtle text-ok"
      }`}
    >
      {children}
    </p>
  );
}
