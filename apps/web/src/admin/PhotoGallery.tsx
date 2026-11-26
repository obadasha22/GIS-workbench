import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, ImagePlus, Star, Trash2, X } from "lucide-react";
import type { Media } from "@damascus/shared";
import type { BackOffice } from "./data/store";
import { MEDIA_PER_GALLERY, uploadPhotos } from "./photos";
import { errorCode, useLoad, useSession } from "./session";
import { FormMessage } from "./ui";

export type PhotoOwner = { type: "listing" | "parcel"; id: string };

/** The stored gallery of a listing or parcel. */
const loadGallery = (back: BackOffice, owner: PhotoOwner) =>
  owner.type === "listing"
    ? back.listing(owner.id).then((l) => l.media)
    : back.parcelMedia(owner.id);

/**
 * Photos of a saved listing or parcel: drop or pick several at once (shrunk to WebP in the
 * browser), drag or use the arrows to reorder, star one to make it the cover (the first).
 */
export default function PhotoGallery({
  owner,
  readOnly = false,
}: {
  owner: PhotoOwner;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const { data, changed } = useSession();
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const loaded = useLoad((back) => loadGallery(back, owner), [owner.type, owner.id]).data;
  const photos = (loaded ?? []).filter((m) => m.kind === "photo");

  async function run(task: () => Promise<unknown>) {
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(photoError(t, e));
    } finally {
      setBusy(null);
      changed();
    }
  }
  function add(files: File[]) {
    if (!files.length) return;
    setBusy({ done: 0, total: files.length });
    void run(() =>
      uploadPhotos(data, owner, files, photos.length, (done) =>
        setBusy({ done, total: files.length }),
      ),
    );
  }
  /** Moves the photo at `from` to `to`; positions are renumbered from 0 to keep them tidy. */
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= photos.length) return;
    const order = [...photos];
    const [item] = order.splice(from, 1);
    order.splice(to, 0, item!);
    setBusy({ done: 0, total: 0 });
    void run(async () => {
      for (const [position, photo] of order.entries())
        if (photo.position !== position)
          await data.updateMedia(photo.id, {
            position,
            caption: photo.caption,
            version: photo.version,
          });
    });
  }
  function remove(photo: Media) {
    if (!confirm(t("admin.photos.deleteConfirm"))) return;
    setBusy({ done: 0, total: 0 });
    void run(() => data.deleteMedia(photo.id));
  }

  const full = photos.length >= MEDIA_PER_GALLERY;
  return (
    <PhotoSection
      hint={readOnly ? null : t("admin.photos.hint")}
      error={error}
      busy={busy}
      onFiles={readOnly || full ? null : add}
    >
      {loaded && photos.length === 0 && (
        <p className="text-sm text-ink-muted">{t("admin.photos.none")}</p>
      )}
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((photo, index) => (
          <li
            key={photo.id}
            draggable={!readOnly && !busy}
            onDragStart={() => setDragged(index)}
            onDragEnd={() => setDragged(null)}
            onDragOver={(e) => dragged !== null && e.preventDefault()}
            onDrop={(e) => {
              if (dragged === null) return;
              e.preventDefault();
              e.stopPropagation();
              move(dragged, index);
              setDragged(null);
            }}
            className={`overflow-hidden rounded-[4px] border bg-surface-elevated ${
              dragged === index ? "border-primary opacity-60" : "border-line"
            } ${readOnly ? "" : "cursor-grab"}`}
          >
            <Thumb cover={index === 0}>
              <MediaImage key={photo.id} media={photo} />
            </Thumb>
            {!readOnly && (
              <div className="flex items-center justify-between p-1">
                <span className="flex">
                  {/* Arrows follow the reading direction: "earlier" points to the start. */}
                  <IconButton
                    label={t("admin.photos.earlier")}
                    disabled={!!busy || index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ChevronLeft className="size-4 gis-icon-rtl" />
                  </IconButton>
                  <IconButton
                    label={t("admin.photos.later")}
                    disabled={!!busy || index === photos.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ChevronRight className="size-4 gis-icon-rtl" />
                  </IconButton>
                  {index > 0 && (
                    <IconButton
                      label={t("admin.photos.makeCover")}
                      disabled={!!busy}
                      onClick={() => move(index, 0)}
                    >
                      <Star className="size-4" />
                    </IconButton>
                  )}
                </span>
                <IconButton
                  label={t("admin.photos.delete")}
                  disabled={!!busy}
                  onClick={() => remove(photo)}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            )}
          </li>
        ))}
      </ol>
    </PhotoSection>
  );
}

/**
 * Photos chosen for a listing that is not saved yet: kept in the page and uploaded right after
 * the first save, so nobody has to save first and come back.
 */
export function PhotoQueue({ files, onChange }: { files: File[]; onChange(files: File[]): void }) {
  const { t } = useTranslation();
  const urls = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);
  return (
    <PhotoSection
      hint={t("admin.photos.queued")}
      error={null}
      busy={null}
      onFiles={(more) => onChange([...files, ...more].slice(0, MEDIA_PER_GALLERY))}
    >
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {files.map((file, index) => (
          <li
            key={urls[index]}
            className="overflow-hidden rounded-[4px] border border-line bg-surface-elevated"
          >
            <Thumb cover={index === 0}>
              <img src={urls[index]} alt="" draggable={false} className="size-full object-cover" />
            </Thumb>
            <div className="flex justify-end p-1">
              <IconButton
                label={t("admin.photos.remove")}
                disabled={false}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                <X className="size-4" />
              </IconButton>
            </div>
          </li>
        ))}
      </ol>
    </PhotoSection>
  );
}

/** The heading, the drop zone (also a file picker, which opens the camera on phones) and errors. */
function PhotoSection(props: {
  hint: string | null;
  error: string | null;
  busy: { done: number; total: number } | null;
  onFiles: ((files: File[]) => void) | null;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [over, setOver] = useState(false);
  const accept = props.onFiles && !props.busy;
  const images = (list: FileList | null | undefined) =>
    Array.from(list ?? []).filter((file) => file.type.startsWith("image/"));
  const drop = (e: DragEvent) => {
    setOver(false);
    if (!accept || !e.dataTransfer.files.length) return;
    e.preventDefault();
    props.onFiles!(images(e.dataTransfer.files));
  };
  return (
    <section className="space-y-3 border-t border-line pt-5" aria-labelledby="photos-title">
      <h2 id="photos-title" className="text-base font-bold text-ink">
        {t("admin.photos.title")}
      </h2>
      {props.onFiles && (
        <label
          onDragOver={(e) => {
            if (!accept || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
          className={`flex cursor-pointer flex-col items-center gap-1 rounded-[4px] border-2 border-dashed px-4 py-5 text-center transition-colors ${
            over ? "border-primary bg-primary-subtle" : "border-line hover:border-primary"
          } ${accept ? "" : "pointer-events-none opacity-60"}`}
        >
          <ImagePlus className="size-6 text-primary" aria-hidden="true" />
          <span className="text-base font-medium text-ink">
            {props.busy?.total
              ? t("admin.photos.uploading", {
                  done: props.busy.done,
                  total: props.busy.total,
                })
              : t("admin.photos.drop")}
          </span>
          {props.hint && <span className="text-sm text-ink-muted">{props.hint}</span>}
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={!accept}
            className="sr-only"
            data-testid="photo-input"
            onChange={(e) => {
              const files = images(e.target.files);
              e.target.value = "";
              if (files.length) props.onFiles!(files);
            }}
          />
        </label>
      )}
      {props.error && <FormMessage tone="error">{props.error}</FormMessage>}
      {props.children}
    </section>
  );
}

/**
 * A stored photo: its small copy first, then the photo itself (photos uploaded before small
 * copies existed have none), then nothing. Staff-only media are fetched with the Bearer token
 * into a blob URL (revoked on unmount) so tokens never appear in URLs. Give it `key={media.id}`
 * where the photo can change.
 */
export function MediaImage({
  media,
  className = "size-full object-cover",
}: {
  media: Media;
  className?: string;
}) {
  const { data } = useSession();
  const isStaff = media.visibility === "staff";
  const [full, setFull] = useState(false);
  const [broken, setBroken] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isStaff) return;
    let active = true;
    let created: string | null = null;
    setBlobUrl(null);
    setBroken(false);
    data
      .fetchMediaBlob(media.id)
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setBlobUrl(created);
      })
      .catch(() => {
        if (active) setBroken(true);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [data, isStaff, media.id]);

  const src = isStaff ? blobUrl : data.mediaUrl(media, full ? undefined : "small");
  if (!src || broken) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => (isStaff || full ? setBroken(true) : setFull(true))}
      className={className}
    />
  );
}

function Thumb({ cover, children }: { cover: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="relative aspect-[4/3] bg-surface">
      {children}
      {cover && (
        <span className="absolute start-1.5 top-1.5 rounded-[2px] bg-primary px-2.5 py-0.5 text-sm font-bold text-on-primary">
          {t("admin.photos.cover")}
        </span>
      )}
    </div>
  );
}

/** The message for a failed photo step: an unreadable file or the API's error code. */
export function photoError(t: (key: string) => string, e: unknown): string {
  return t(
    e instanceof Error && e.message === "encode_failed"
      ? "admin.photos.unreadable"
      : `admin.errors.${errorCode(e)}`,
  );
}

function IconButton(props: {
  label: string;
  disabled: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex size-8 items-center justify-center rounded-[4px] text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-40"
    >
      {props.children}
    </button>
  );
}
