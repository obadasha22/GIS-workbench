import type { ListingPin } from "@damascus/shared";

export type ResultsMapProps = {
  pins: ListingPin[];
  failed: boolean;
  hovered: string | null;
  selected: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  /** Whether the phone view shows the map (it resizes when shown). */
  visible: boolean;
  search: string;
};

// The map pane arrives with D3.
export default function ResultsMap(_props: ResultsMapProps) {
  return <div className="h-full bg-surface" />;
}
