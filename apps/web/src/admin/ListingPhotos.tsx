import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp, ImagePlus, Trash2 } from "lucide-react";
import type { Listing, Media } from "@damascus/shared";
import { shrinkPhoto } from "./photos";
import { errorCode, useLoad, useSession } from "./session";
import { FormMessage } from "./ui";

/** Photos of a saved listing: shrunk to WebP in the browser, ordered, the first is the cover. */
export default function ListingPhotos({ listing }: { listing: Listing }) {
  const { t } = useTranslation();
  const { data, changed } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const media = (
    useLoad((back) => back.listing(listing.id), [listing.id]).data?.media ?? []
  ).filter((m) => m.kind === "photo");

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(
        t(
          e instanceof Error && e.message === "encode_failed"
            ? "admin.photos.unreadable"
            : `admin.errors.${errorCode(e)}`,
        ),
      );
    } finally {
      setBusy(false);
      changed();
    }
  }
  function add(files: FileList) {
    void run(async () => {
      let position = media.length;
      for (const file of Array.from(files)) {
        if (position > 99) break;
        const photo = await shrinkPhoto(file).catch(() => {
          throw new Error("encode_failed");
        });
        await data.uploadMedia(
          photo.blob,
          {
            ownerType: "listing",
            ownerId: listing.id,
            kind: "photo",
            position: position++,
            visibility: "public",
          },
          { width: photo.width, height: photo.height },
        );
      }
    });
  }
  /** Swaps a photo with its neighbour; positions are renumbered from 0 to keep them tidy. */
  function move(index: number, by: -1 | 1) {
    const order = [...media];
    const [item] = order.splice(index, 1);
    order.splice(index + by, 0, item!);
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
    if (confirm(t("admin.photos.deleteConfirm"))) void run(() => data.deleteMedia(photo.id));
  }

  return (
    <section className="space-y-3 border-t border-line pt-5" aria-labelledby="photos-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="photos-title" className="text-sm font-bold text-ink">
          {t("admin.photos.title")}
        </h2>
        <label
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface-elevated px-3 py-2 text-sm font-medium text-ink hover:bg-surface ${busy ? "pointer-events-none opacity-50" : ""}`}
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          {t("admin.photos.add")}
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            data-testid="photo-input"
            onChange={(e) => {
              if (e.target.files?.length) add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <p className="text-xs text-ink-muted">{t("admin.photos.hint")}</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {media.map((photo, index) => (
          <li
            key={photo.id}
            className="overflow-hidden rounded-lg border border-line bg-surface-elevated"
          >
            <div className="relative aspect-[4/3] bg-surface">
              <img src={data.mediaUrl(photo)} alt="" className="size-full object-cover" />
              {index === 0 && (
                <span className="absolute start-1.5 top-1.5 rounded-full bg-primary px-2 py-0.5 text-[11px] text-white">
                  {t("admin.photos.cover")}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between p-1">
              <span className="flex">
                <IconButton
                  label={t("admin.photos.earlier")}
                  disabled={busy || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ChevronUp className="size-4" />
                </IconButton>
                <IconButton
                  label={t("admin.photos.later")}
                  disabled={busy || index === media.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ChevronDown className="size-4" />
                </IconButton>
              </span>
              <IconButton
                label={t("admin.photos.delete")}
                disabled={busy}
                onClick={() => remove(photo)}
              >
                <Trash2 className="size-4" />
              </IconButton>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function IconButton(props: {
  label: string;
  disabled: boolean;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-40"
    >
      {props.children}
    </button>
  );
}
