import type { ListingPublic } from "@damascus/shared";
import { Gallery, useGalleryKeys } from "@damascus/ui";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { galleryMedia, mediaUrl } from "../lib/media";
import { localized } from "../lib/text";
import Photo from "./Photo";

/** The listing's photos: one large and four small, and a full-screen viewer for all of them. */
export default function ListingGallery({ listing }: { listing: ListingPublic }) {
  const { t, i18n } = useTranslation();
  const media = galleryMedia(listing.media);
  const [open, setOpen] = useState<number | null>(null);
  const images = media.map((item, index) => {
    const caption = item.caption ? localized(item.caption, i18n.language) : undefined;
    return {
      src: mediaUrl(item.key)!,
      alt: caption ?? t("listing.photo", { value: index + 1, total: media.length }),
      caption,
    };
  });
  return (
    <>
      <Gallery
        images={images}
        allLabel={t("listing.showAll", { value: images.length })}
        placeholder={
          <figure className="flex h-full w-full flex-col">
            <Photo category={listing.category} className="min-h-0 w-full flex-1" />
            <figcaption className="bg-surface-elevated px-3 py-2 text-sm text-ink-muted">
              {t("listing.noPhotos")}
            </figcaption>
          </figure>
        }
        onOpen={setOpen}
      />
      {open !== null && (
        <Viewer
          start={open}
          images={images}
          kinds={media.map((item) => t(`listing.mediaKinds.${item.kind}`))}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function Viewer({
  start,
  images,
  kinds,
  onClose,
}: {
  start: number;
  images: { src: string; alt: string; caption?: string }[];
  kinds: string[];
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const close = useCallback(() => onClose(), [onClose]);
  const [index, setIndex] = useGalleryKeys(images.length, close);
  // The viewer opens on the photo that was clicked.
  useEffect(() => setIndex(start), [start, setIndex]);
  const swipeFrom = useRef<number | null>(null);
  const move = (step: number) => setIndex((i) => (i + step + images.length) % images.length);
  const rtl = i18n.language === "ar";
  const image = images[index]!;
  // In RTL the next photo is to the left: the left button goes forward.
  const Back = rtl ? ChevronRight : ChevronLeft;
  const Forward = rtl ? ChevronLeft : ChevronRight;
  return (
    <div
      role="dialog"
      aria-modal
      aria-label={image.alt}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 text-white"
      onPointerDown={(event) => (swipeFrom.current = event.clientX)}
      onPointerUp={(event) => {
        const from = swipeFrom.current;
        swipeFrom.current = null;
        if (from === null || Math.abs(event.clientX - from) < 50) return;
        // A swipe towards the reading start shows the next photo.
        const towardsLeft = event.clientX < from;
        move(towardsLeft === rtl ? -1 : 1);
      }}
    >
      <div className="flex items-center gap-3 p-3 text-sm">
        <span className="rounded bg-white/15 px-2 py-0.5">{kinds[index]}</span>
        <span className="ltr-nums">
          {t("listing.photo", { value: index + 1, total: images.length })}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ms-auto rounded-full p-2 hover:bg-white/15"
          aria-label={t("listing.closeViewer")}
        >
          <X className="size-6" aria-hidden />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-12">
        <img src={image.src} alt={image.alt} className="max-h-full max-w-full object-contain" />
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => move(-1)}
              className="absolute start-2 rounded-full bg-white/15 p-2 hover:bg-white/25"
              aria-label={t("listing.previousPhoto")}
            >
              <Back className="size-6" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => move(1)}
              className="absolute end-2 rounded-full bg-white/15 p-2 hover:bg-white/25"
              aria-label={t("listing.nextPhoto")}
            >
              <Forward className="size-6" aria-hidden />
            </button>
          </>
        )}
      </div>
      {image.caption && <p className="p-4 text-center text-sm">{image.caption}</p>}
    </div>
  );
}
