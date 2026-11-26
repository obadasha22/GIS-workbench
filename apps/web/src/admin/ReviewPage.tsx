import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ArrowLeft, Check, Download, FileText, TriangleAlert, Undo2 } from "lucide-react";
import type { HistoryEntry, Listing, Media, Parcel, StatusEvent } from "@damascus/shared";
import MapCanvas from "../map/MapCanvas";
import "../map/workspace.css";
import { RequireAccess } from "./AdminLayout";
import { sampleUsers } from "./data/store";
import { useFormat } from "./format";
import { MINE, outlineFeatures, PUBLISHED } from "./outline-map";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";

/** /admin/review: listings and parcels waiting for a supervisor, to approve or send back. */
export default function ReviewPage() {
  return (
    <RequireAccess page="review">
      <ReviewQueue />
    </RequireAccess>
  );
}

type Item = { type: "listing"; record: Listing } | { type: "parcel"; record: Parcel };
type Message = { tone: "error" | "ok"; text: string };

function ReviewQueue() {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Item | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const queue = useLoad((back) => back.review(), []).data;

  if (open)
    return (
      <ReviewItem
        item={open}
        onDone={(done) => {
          setOpen(null);
          setMessage(done);
        }}
      />
    );
  const items: Item[] = [
    ...(queue?.listings ?? []).map((record) => ({ type: "listing" as const, record })),
    ...(queue?.parcels ?? []).map((record) => ({ type: "parcel" as const, record })),
  ];
  return (
    <section className="mx-auto max-w-4xl space-y-4 p-4 md:p-6">
      <h1 className="text-2xl font-bold text-ink">{t("admin.nav.review")}</h1>
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      {queue && items.length === 0 && (
        <p className="rounded-[4px] border border-line bg-surface-elevated p-4 text-base text-ink-muted">
          {t("admin.review.empty")}
        </p>
      )}
      {(["listing", "parcel"] as const).map((type) => {
        const group = items.filter((item) => item.type === type);
        if (group.length === 0) return null;
        return (
          <div key={type}>
            <h2 className="mb-2 text-base font-bold text-ink-muted">
              {t(`admin.review.${type}s`)} ({group.length})
            </h2>
            <ul className="divide-y divide-line rounded-[4px] border border-line bg-surface-elevated">
              {group.map((item) => (
                <li key={item.record.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setMessage(null);
                      setOpen(item);
                    }}
                    className="flex w-full items-center justify-between gap-3 p-3.5 text-start transition-colors hover:bg-surface"
                  >
                    <ItemSummary item={item} />
                    <StatusBadge status={item.record.status} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** Title and key facts of a waiting record, with who sent it and when. */
function ItemSummary({ item }: { item: Item }) {
  const { t } = useTranslation();
  const format = useFormat();
  const facts =
    item.type === "listing"
      ? [
          format.label("listing_subtype", item.record.subtype),
          format.label("deal_type", item.record.dealType),
          item.record.price
            ? format.money(item.record.price.amount, item.record.price.currency)
            : t("admin.listings.onRequest"),
        ]
      : [
          t("admin.parcels.areaValue", { area: format.number(item.record.areaMeasuredM2) }),
          ...(item.record.legalClass ? [format.label("legal_class", item.record.legalClass)] : []),
          t(`admin.parcels.sources.${item.record.source}`),
        ];
  return (
    <span className="min-w-0">
      <span className="block truncate text-base font-bold text-ink">{itemTitle(item, t)}</span>
      <span className="block text-sm font-medium text-ink-muted">{facts.join(" · ")}</span>
      <span className="block text-sm text-ink-muted">
        {t("admin.review.by", { name: actorName(item.record.updatedBy, t) })} ·{" "}
        {t("admin.review.sent", { when: format.dateTime(item.record.updatedAt) })}
      </span>
    </span>
  );
}

function itemTitle(item: Item, t: (key: string) => string): string {
  if (item.type === "listing") return item.record.title.ar;
  const { cadastralZone, parcelNumber } = item.record;
  return [cadastralZone, parcelNumber].filter(Boolean).join(" ") || t("admin.parcels.unnamed");
}

function actorName(id: string, t: (key: string) => string): string {
  if (id === "system") return t("admin.review.system");
  // Isolated, so a Latin name keeps its order inside an Arabic sentence.
  return `⁨${sampleUsers.find((user) => user.id === id)?.displayName ?? id}⁩`;
}

/** One waiting record: approve it, or send it back to draft with a note; then its history. */
function ReviewItem({ item, onDone }: { item: Item; onDone: (message: Message | null) => void }) {
  const { t } = useTranslation();
  const { data, changed } = useSession();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { record } = item;
  const editor =
    item.type === "listing" ? `/admin/listings/${record.id}` : `/admin/parcels?id=${record.id}`;

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const change = { note: note.trim() || null, version: record.version };
    try {
      if (item.type === "listing")
        await data.listingStatus(record.id, { ...change, to: approve ? "active" : "draft" });
      else await data.parcelStatus(record.id, { ...change, to: approve ? "published" : "draft" });
      changed();
      onDone({ tone: "ok", text: t(approve ? "admin.review.approved" : "admin.review.returned") });
    } catch (e) {
      setError(t(`admin.errors.${errorCode(e)}`));
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-4xl space-y-4 p-4 md:p-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onDone(null)}
          title={t("admin.back")}
          aria-label={t("admin.back")}
          className="flex size-9 shrink-0 items-center justify-center rounded-[4px] text-ink-muted hover:bg-surface hover:text-ink"
        >
          <ArrowLeft className="size-4 gis-icon-rtl" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-2xl font-bold text-ink">{itemTitle(item, t)}</h1>
        <StatusBadge status={record.status} />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-[4px] border border-line-strong bg-surface-elevated p-4">
        <ItemSummary item={item} />
        <Link to={editor} className="shrink-0 text-sm font-bold text-link hover:underline">
          {t("admin.review.openEditor")}
        </Link>
      </div>
      {item.type === "listing" && <ListingEvidence listing={item.record} />}
      <div className="space-y-3 rounded-[4px] border border-line-strong bg-surface-elevated p-4">
        <Field label={t("admin.review.note")}>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={1000}
            className={inputClass}
          />
          <span className="mt-1 block text-sm font-normal text-ink-muted">
            {t("admin.review.noteHint")}
          </span>
        </Field>
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <div className="flex flex-wrap gap-2">
          <Button tone="primary" disabled={busy} onClick={() => decide(true)}>
            <Check className="size-4" aria-hidden="true" />
            {t("admin.review.approve")}
          </Button>
          <Button tone="danger" disabled={busy || !note.trim()} onClick={() => decide(false)}>
            <Undo2 className="size-4 gis-icon-rtl" aria-hidden="true" />
            {t("admin.review.return")}
          </Button>
        </div>
      </div>
      <HistoryList type={item.type} id={record.id} />
    </section>
  );
}

/**
 * What the reviewer checks on a listing (V4-6): the land outline it sits on, flagged when an
 * agent drew it, and the authority documents the author attached.
 */
function ListingEvidence({ listing }: { listing: Listing }) {
  const { t } = useTranslation();
  const format = useFormat();
  const parcel = useLoad(
    (back) => (listing.parcelId ? back.parcel(listing.parcelId) : Promise.resolve(null)),
    [listing.parcelId],
  ).data;
  const documents = (
    useLoad((back) => back.listing(listing.id), [listing.id]).data?.media ?? []
  ).filter((m) => m.kind === "document");
  const traced = parcel?.source === "agent_trace";
  return (
    <div className="space-y-3 rounded-[4px] border border-line-strong bg-surface-elevated p-3">
      <h2 className="text-sm font-bold text-ink-muted">{t("admin.review.land")}</h2>
      {!listing.parcelId && <p className="text-sm text-ink-muted">{t("admin.review.noLand")}</p>}
      {parcel && (
        <>
          <div className="gis-map-plain relative h-64 overflow-hidden rounded-[4px] border border-line">
            <MapCanvas
              features={outlineFeatures([{ ...parcel, mine: traced }])}
              layers={[PUBLISHED, MINE]}
              selected={parcel.id}
              editing={null}
              onSelect={() => undefined}
              onCreated={() => undefined}
              onReady={() => undefined}
            />
          </div>
          <p className="text-sm text-ink">
            {t("admin.parcels.areaValue", { area: format.number(parcel.areaMeasuredM2) })} ·{" "}
            {t(`admin.parcels.sources.${parcel.source}`)} · {t(`admin.status.${parcel.status}`)}
          </p>
          {traced && (
            <p
              data-testid="traced-land"
              className="flex items-start gap-2 rounded-[4px] bg-gold-subtle px-2 py-1.5 text-sm text-gold-ink"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                {t("admin.review.traced")}{" "}
                <Link to={`/admin/parcels?id=${parcel.id}`} className="font-medium underline">
                  {t("admin.review.openParcel")}
                </Link>
              </span>
            </p>
          )}
        </>
      )}
      <h2 className="text-sm font-bold text-ink-muted">{t("admin.review.authority")}</h2>
      {documents.length === 0 ? (
        <p className="text-sm text-danger">{t("admin.review.noAuthority")}</p>
      ) : (
        <ul data-testid="authority-documents" className="space-y-2">
          {documents.map((doc) => (
            <AuthorityDocumentItem key={doc.id} doc={doc} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Displays one authority document. Staff-only files are fetched via `fetchMediaBlob` with the
 * Bearer header into an object URL (revoked on unmount) for image preview and open/download.
 */
function AuthorityDocumentItem({ doc }: { doc: Media }) {
  const { t } = useTranslation();
  const { data } = useSession();
  const isStaff = doc.visibility === "staff";
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isStaff) return;
    let active = true;
    setError(null);
    data
      .fetchMediaBlob(doc.id)
      .then((blob) => {
        if (!active) return;
        const created = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = created;
        setBlobUrl(created);
      })
      .catch(() => {
        // Opening via click can still retry and surface the error to the reviewer.
      });
    return () => {
      active = false;
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      setBlobUrl(null);
    };
  }, [data, doc.id, isStaff]);

  async function openStaffDocument() {
    setError(null);
    if (urlRef.current) {
      window.open(urlRef.current, "_blank", "noopener,noreferrer");
      return;
    }
    setLoading(true);
    try {
      const blob = await data.fetchMediaBlob(doc.id);
      const created = URL.createObjectURL(blob);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = created;
      setBlobUrl(created);
      window.open(created, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(t(`admin.errors.${errorCode(e)}`));
    } finally {
      setLoading(false);
    }
  }

  const name = doc.caption?.ar || t("admin.agentFlow.document");
  const isImage = doc.contentType.startsWith("image/");
  const downloadName = doc.key.split("/").pop() || doc.id;
  const publicHref = isStaff ? undefined : data.mediaUrl(doc);

  return (
    <li className="space-y-1 text-sm">
      <div className="flex items-center gap-2">
        {isStaff && isImage && blobUrl ? (
          <img
            src={blobUrl}
            alt=""
            className="size-10 shrink-0 rounded border border-line object-cover"
          />
        ) : (
          <FileText className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
        )}
        {isStaff ? (
          <>
            <button
              type="button"
              disabled={loading}
              onClick={() => void openStaffDocument()}
              className="text-link underline disabled:opacity-50"
            >
              {name}
            </button>
            {blobUrl && (
              <a
                href={blobUrl}
                download={downloadName}
                title={name}
                aria-label={name}
                className="inline-flex size-7 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink"
              >
                <Download className="size-4" aria-hidden="true" />
              </a>
            )}
          </>
        ) : publicHref ? (
          <a href={publicHref} target="_blank" rel="noopener noreferrer" className="text-link underline">
            {name}
          </a>
        ) : (
          <span className="text-ink">{name}</span>
        )}
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}

type Row = { at: string; actorId: string; version?: number; event?: StatusEvent };

/** Saved versions and status changes in one list, newest first. */
function HistoryList({ type, id }: { type: Item["type"]; id: string }) {
  const { t } = useTranslation();
  const format = useFormat();
  const log = useLoad((back) => back.history(type, id), [type, id]).data;
  if (!log) return null;
  const rows = timeline(log.history, log.events);
  return (
    <div>
      <h2 className="mb-2 text-sm font-bold text-ink-muted">{t("admin.review.history")}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("admin.review.noHistory")}</p>
      ) : (
        <ol className="space-y-2 border-s-2 border-line ps-3">
          {rows.map((row, index) => (
            <li key={index} className="text-sm">
              <span className="block text-sm text-ink-muted">
                {format.dateTime(row.at)} · {actorName(row.actorId, t)}
              </span>
              <span className="block text-ink">
                {row.event
                  ? t("admin.review.moved", {
                      from: t(`admin.status.${row.event.fromStatus}`),
                      to: t(`admin.status.${row.event.toStatus}`),
                    })
                  : t("admin.review.version", { version: row.version })}
              </span>
              {row.event?.note && (
                <span className="mt-0.5 block whitespace-pre-line rounded-[4px] bg-surface px-2.5 py-1.5 text-sm text-ink-body">
                  {row.event.note}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** A status change and the version it wrote share a time; they show as one row. */
function timeline(history: HistoryEntry[], events: StatusEvent[]): Row[] {
  const rows: Row[] = history.map((h) => ({
    at: h.createdAt,
    actorId: h.actorId,
    version: h.version,
  }));
  for (const event of events) {
    const row = rows.find((r) => r.at === event.createdAt && !r.event);
    if (row) row.event = event;
    else rows.push({ at: event.createdAt, actorId: event.actorId, event });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at) || (b.version ?? 0) - (a.version ?? 0));
}
