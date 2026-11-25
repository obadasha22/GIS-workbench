import {
  useEffect,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ImgHTMLAttributes,
  type ReactNode,
} from "react";
import { BRAND_LOGOS, type GisLogoVariant } from "./brand";

// The shared components. No strings inside: every label comes from props, so each app passes
// its own translations (ar/en). Styles are in components.css.

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "ghost" | "gold" | "danger";
export function Button({
  variant = "secondary",
  size,
  block,
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "small";
  block?: boolean;
}) {
  return (
    <button
      type={type}
      className={cx(
        "gis-btn",
        `gis-btn--${variant}`,
        size && `gis-btn--${size}`,
        block && "gis-btn--block",
        className,
      )}
      {...props}
    />
  );
}

/** A toggle chip with an optional colour swatch and count; zero counts are dimmed, not hidden. */
export function Chip({
  pressed,
  onToggle,
  color,
  count,
  children,
  className,
}: {
  pressed: boolean;
  onToggle: () => void;
  color?: string;
  count?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cx("gis-chip", count === 0 && "gis-chip--empty", className)}
    >
      {color && <span className="gis-chip__swatch" style={{ background: color }} aria-hidden />}
      <span>{children}</span>
      {count !== undefined && <span className="gis-chip__count">{count}</span>}
    </button>
  );
}

export function Card({
  interactive,
  selected,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean; selected?: boolean }) {
  return (
    <div
      className={cx(
        "gis-card",
        interactive && "gis-card--interactive",
        selected && "gis-card--selected",
        className,
      )}
      {...props}
    />
  );
}

export function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="gis-filter-group">
      <legend className="gis-filter-group__title">{title}</legend>
      <div className="gis-filter-group__options">{children}</div>
    </fieldset>
  );
}

export type TagTone = "primary" | "gold" | "neutral" | "warn" | "danger";
export function Tag({
  tone = "primary",
  children,
  color,
}: {
  tone?: TagTone;
  children: ReactNode;
  /** A swatch before the text (owner colours). */
  color?: string;
}) {
  return (
    <span className={cx("gis-tag", tone !== "primary" && `gis-tag--${tone}`)}>
      {color && <span className="gis-chip__swatch" style={{ background: color }} aria-hidden />}
      {children}
    </span>
  );
}

export const SHEET_HEIGHTS = ["peek", "half", "full"] as const;
export type SheetHeight = (typeof SHEET_HEIGHTS)[number];
/** A bottom sheet with three heights on phones and tablets; a plain panel from 1024px. */
export function Sheet({
  height,
  onHeight,
  handleLabel,
  children,
  className,
}: {
  height: SheetHeight;
  onHeight: (height: SheetHeight) => void;
  /** The handle's accessible name ("show more results"). */
  handleLabel: string;
  children: ReactNode;
  className?: string;
}) {
  const next = SHEET_HEIGHTS[(SHEET_HEIGHTS.indexOf(height) + 1) % SHEET_HEIGHTS.length]!;
  return (
    <section className={cx("gis-sheet", className)} data-height={height}>
      <button
        type="button"
        className="gis-sheet__handle"
        aria-label={handleLabel}
        aria-expanded={height === "full"}
        onClick={() => onHeight(next)}
      />
      <div className="gis-sheet__body">{children}</div>
    </section>
  );
}

export function SidePanel({
  title,
  closeLabel,
  onClose,
  footer,
  children,
}: {
  title: ReactNode;
  closeLabel: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <aside
      className="gis-side-panel"
      role="dialog"
      aria-label={typeof title === "string" ? title : undefined}
    >
      <div className="gis-side-panel__header">
        <span>{title}</span>
        <Button variant="ghost" size="small" onClick={onClose} aria-label={closeLabel}>
          ✕
        </Button>
      </div>
      <div className="gis-side-panel__body">{children}</div>
      {footer && <div className="gis-side-panel__footer">{footer}</div>}
    </aside>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="gis-stepper">
      {steps.map((label, i) => (
        <li
          key={label}
          className="gis-stepper__step"
          data-state={i < current ? "done" : i === current ? "current" : "todo"}
          aria-current={i === current ? "step" : undefined}
        >
          <span className="gis-stepper__number ltr-nums">{i + 1}</span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

export type Column<T> = { key: string; header: ReactNode; cell: (row: T) => ReactNode };
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  selected,
  onRowClick,
  caption,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  selected?: string | null;
  onRowClick?: (row: T) => void;
  caption?: string;
}) {
  return (
    <div className="gis-table-wrap">
      <table className="gis-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            return (
              <tr
                key={key}
                data-selected={selected === key}
                data-clickable={Boolean(onRowClick)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((column) => (
                  <td key={column.key}>{column.cell(row)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export type GalleryImage = { src: string; alt: string; caption?: string };
/** One large photo and four small; `onOpen` opens the full viewer at an index. */
export function Gallery({
  images,
  allLabel,
  placeholder,
  onOpen,
}: {
  images: GalleryImage[];
  /** "Show all photos (N)". */
  allLabel: string;
  /** Shown when there is no photo: never a broken image. */
  placeholder: ReactNode;
  onOpen: (index: number) => void;
}) {
  if (images.length === 0) return <div className="gis-gallery__placeholder">{placeholder}</div>;
  return (
    <div className="gis-gallery">
      {images.slice(0, 5).map((image, i) => (
        <button
          key={image.src}
          type="button"
          className="gis-gallery__item"
          onClick={() => onOpen(i)}
          aria-label={image.alt}
        >
          <img src={image.src} alt="" loading={i === 0 ? "eager" : "lazy"} />
        </button>
      ))}
      {images.length > 1 && (
        <Button className="gis-gallery__all" size="small" onClick={() => onOpen(0)}>
          {allLabel}
        </Button>
      )}
    </div>
  );
}

/** The full-screen viewer: arrow keys and swipes move, Escape closes. */
export function useGalleryKeys(count: number, onClose: () => void) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      // In RTL the next photo is to the left; both arrows wrap.
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const rtl = document.documentElement.dir === "rtl";
        const forward = (event.key === "ArrowLeft") === rtl;
        setIndex((i) => (i + (forward ? 1 : count - 1)) % count);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [count, onClose]);
  return [index, setIndex] as const;
}

export type LegendItem = { label: string; color: string };
export function Legend({ title, items }: { title: string; items: LegendItem[] }) {
  return (
    <ul className="gis-legend" aria-label={title}>
      <li className="gis-legend__title">{title}</li>
      {items.map((item) => (
        <li key={item.label} className="gis-legend__item">
          <span
            className="gis-legend__swatch"
            style={{ borderColor: item.color, background: `${item.color}33` }}
            aria-hidden
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Official GIS Brandkit v1.0 logo mark. Always uses the `_on-dark` variant on navy/dark surfaces. */
export function GisLogo({
  variant = "horizontal",
  onDark = false,
  alt = "GIS",
  className,
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  variant?: GisLogoVariant;
  onDark?: boolean;
}) {
  const src = BRAND_LOGOS[variant][onDark ? "dark" : "light"];
  return (
    <img
      src={src}
      alt={alt}
      dir="ltr"
      draggable={false}
      className={cx("gis-logo", `gis-logo--${variant}`, className)}
      {...props}
    />
  );
}

/** The Summit Navy header brand lockup (horizontal on-dark logo + optional distinct product name). */
export function BrandMark({ name, short }: { name: string; short?: string }) {
  const showName = name.trim().toUpperCase() !== "GIS";
  return (
    <>
      <GisLogo variant="horizontal" onDark alt={showName ? "" : name} aria-hidden={showName || undefined} className="gis-header__logo-img" />
      {showName && (
        <>
          <span className="gis-header__divider" aria-hidden />
          {short ? (
            <>
              <span className="gis-header__name gis-header__name--short">{short}</span>
              <span className="gis-header__name gis-header__name--long">{name}</span>
            </>
          ) : (
            <span className="gis-header__name">{name}</span>
          )}
        </>
      )}
    </>
  );
}

/** The Summit Navy app bar (consistent in light and dark modes). */
export function Header({ brand, children }: { brand: ReactNode; children?: ReactNode }) {
  return (
    <header className="gis-header">
      {brand}
      <span className="gis-header__spacer" />
      {children}
    </header>
  );
}
