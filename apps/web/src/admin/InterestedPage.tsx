import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Phone, PhoneCall } from "lucide-react";
import type { ContactRevealGroup, ContactRevealState } from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { useFormat } from "./format";
import { errorCode, useLoad, useSession } from "./session";
import { Button } from "./ui";

/** Every logged call or WhatsApp tap, grouped per listing and client (UX-10). */
export default function InterestedPage() {
  return (
    <RequireAccess page="interested">
      <InterestedList />
    </RequireAccess>
  );
}

function InterestedList() {
  const { t, i18n } = useTranslation();
  const format = useFormat();
  const { data, changed } = useSession();
  const [state, setState] = useState<"" | ContactRevealState>("open");
  const [marking, setMarking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const page = useLoad((back) => back.contactReveals({ state: state || undefined }), [state]).data;
  const rows = page?.items ?? [];
  const title = (row: ContactRevealGroup) =>
    i18n.language === "ar" ? row.listingTitle.ar : (row.listingTitle.en ?? row.listingTitle.ar);

  async function mark(row: ContactRevealGroup) {
    setMarking(`${row.listingId}:${row.viewerId}`);
    setError(null);
    try {
      await data.followUpReveal(row.listingId, row.viewerId);
      changed();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setMarking(null);
    }
  }

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t("admin.nav.interested")}</h1>
          <p className="text-sm text-ink-muted">{t("admin.interested.subtitle")}</p>
        </div>
        <select
          value={state}
          onChange={(event) => setState(event.target.value as "" | ContactRevealState)}
          className="rounded-[4px] border border-line bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none"
          aria-label={t("admin.interested.filterState")}
        >
          <option value="open">{t("admin.interested.open")}</option>
          <option value="done">{t("admin.interested.done")}</option>
          <option value="">{t("admin.interested.all")}</option>
        </select>
      </div>

      {error && <p className="mt-3 text-sm font-medium text-danger">{error}</p>}

      <div className="mt-4 overflow-hidden rounded-[4px] border border-line bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm text-ink-body">
            <thead className="border-b border-line bg-surface text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-bold">{t("admin.interested.client")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.interested.listing")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.interested.taps")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.interested.lastTap")}</th>
                <th className="px-4 py-3 text-end font-bold">{t("admin.interested.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => {
                const key = `${row.listingId}:${row.viewerId}`;
                return (
                  <tr key={key} className="hover:bg-surface/50">
                    <td className="px-4 py-3">
                      <p className="font-bold text-ink">{row.viewerName}</p>
                      {row.viewerPhone && (
                        <a
                          href={`tel:${row.viewerPhone}`}
                          className="mt-0.5 flex items-center gap-1 text-sm font-medium text-link hover:underline"
                          title={t("admin.interested.callHint")}
                        >
                          <Phone className="size-3.5" aria-hidden />
                          <span dir="ltr">{row.viewerPhone}</span>
                        </a>
                      )}
                      {row.viewerEmail && (
                        <p className="text-sm text-ink-muted" dir="ltr">
                          {row.viewerEmail}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="line-clamp-2 font-medium text-ink">{title(row)}</p>
                      {row.followedUpAt && (
                        <p className="mt-0.5 text-sm font-medium text-ok">
                          {t("admin.interested.followedUp", {
                            date: format.dateTime(row.followedUpAt),
                          })}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-bold text-ink ltr-nums">
                      {format.number(row.reveals)}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {format.dateTime(row.lastRevealedAt)}
                    </td>
                    <td className="px-4 py-3 text-end">
                      {!row.followedUpAt && (
                        <Button
                          tone="primary"
                          onClick={() => void mark(row)}
                          disabled={marking === key}
                        >
                          <PhoneCall className="size-4" aria-hidden />
                          {marking === key
                            ? t("admin.interested.marking")
                            : t("admin.interested.mark")}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-base text-ink-muted">
                    {t("admin.interested.empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
