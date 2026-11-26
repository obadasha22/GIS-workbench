import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import {
  catalogCodes,
  catalogStore,
  ownershipShares,
  PARTY_KINDS,
  RIGHT_TYPES,
  SHARES_TOTAL,
  type Parcel,
  type Party,
  type PartyKind,
  type RightType,
} from "@damascus/shared";
import { errorCode, useLoad, useSession } from "./session";
import { useFormat } from "./format";
import { Button, Field, FormMessage, inputClass } from "./ui";

/** A parcel's owners and other rights, with the ownership shares out of 2400. */
export default function ParcelRights({ parcel }: { parcel: Parcel }) {
  const { t } = useTranslation();
  const { data, changed } = useSession();
  const format = useFormat();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loaded = useLoad((back) => back.parcelRights(parcel.id), [parcel.id]).data;
  if (!loaded) return null;
  const { rights, parties } = loaded;
  const today = new Date().toISOString().slice(0, 10);
  const held = ownershipShares(rights, today).get(parcel.id) ?? 0;
  const name = (party: Party | undefined) => party?.name.ar ?? "—";

  async function remove(id: string) {
    if (!confirm(t("admin.rights.deleteConfirm"))) return;
    try {
      await data.deleteRight(id);
      changed();
    } catch (e) {
      setError(t(`admin.errors.${errorCode(e)}`));
    }
  }

  return (
    <section className="space-y-3 border-t border-line pt-4" aria-labelledby="rights-title">
      <h2 id="rights-title" className="text-base font-bold text-ink">
        {t("admin.rights.title")}
      </h2>
      <div>
        <div
          className="h-2 overflow-hidden rounded-[2px] bg-surface"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={SHARES_TOTAL}
          aria-valuenow={held}
          aria-label={t("admin.rights.sharesHeld")}
        >
          <div
            className="h-full rounded-[2px] bg-primary"
            style={{ width: `${Math.min(100, (held / SHARES_TOTAL) * 100)}%` }}
          />
        </div>
        <p className="mt-1 text-sm text-ink-muted ltr-nums" data-testid="shares-total">
          {t("admin.rights.sharesSummary", {
            held: format.number(held),
            total: format.number(SHARES_TOTAL),
          })}
        </p>
      </div>
      <ul className="divide-y divide-line rounded-[4px] border border-line">
        {rights.length === 0 && (
          <li className="p-3 text-sm text-ink-muted">{t("admin.rights.none")}</li>
        )}
        {rights.map((right) => (
          <li key={right.id} className="flex items-center justify-between gap-2 p-3">
            <span className="min-w-0">
              <span className="block truncate text-base font-medium text-ink">
                {name(parties.find((p) => p.id === right.partyId))}
              </span>
              <span className="block text-sm text-ink-muted">
                {format.label("right_type", right.type)}
                {right.shares !== null &&
                  ` · ${t("admin.rights.sharesValue", { shares: format.number(right.shares) })}`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => remove(right.id)}
              title={t("admin.rights.delete")}
              aria-label={t("admin.rights.delete")}
              className="flex size-9 shrink-0 items-center justify-center rounded-[4px] text-ink-muted hover:bg-danger-subtle hover:text-danger"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {adding ? (
        <AddRight
          parcel={parcel}
          free={SHARES_TOTAL - held}
          onDone={() => {
            setAdding(false);
            changed();
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <Button onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden="true" />
          {t("admin.rights.add")}
        </Button>
      )}
    </section>
  );
}

/** Picks a known party or adds one (kind and Arabic name only), then the right and shares. */
function AddRight({
  parcel,
  free,
  onDone,
  onCancel,
}: {
  parcel: Parcel;
  free: number;
  onDone(): void;
  onCancel(): void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();
  const format = useFormat();
  const [query, setQuery] = useState("");
  const [party, setParty] = useState<Party | null>(null);
  const [newParty, setNewParty] = useState<{
    kind: PartyKind;
    name: string;
    stateBody: string;
  } | null>(null);
  const [type, setType] = useState<RightType>("ownership");
  const [shares, setShares] = useState(free > 0 ? String(free) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const found = useLoad((back) => back.parties(query), [query]).data ?? [];
  const withShares = type === "ownership" || type === "usufruct";
  const count = Number(shares);
  const sharesValid = Number.isInteger(count) && count >= 1 && count <= SHARES_TOTAL;
  const tooMany = type === "ownership" && sharesValid && count > free;
  const partyReady = party
    ? true
    : newParty !== null &&
      newParty.name.trim() !== "" &&
      (newParty.kind !== "state_body" || newParty.stateBody !== "");
  const ready =
    partyReady &&
    (!withShares || (shares === "" && type === "usufruct") || sharesValid) &&
    !tooMany;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      let partyId = party?.id;
      if (!partyId && newParty) {
        partyId = crypto.randomUUID();
        await data.putParty(partyId, {
          kind: newParty.kind,
          name: { ar: newParty.name.trim() },
          stateBody: newParty.kind === "state_body" ? newParty.stateBody : null,
          version: 0,
        });
      }
      await data.putRight(crypto.randomUUID(), {
        parcelId: parcel.id,
        partyId: partyId!,
        type,
        shares: withShares && shares !== "" ? count : null,
        version: 0,
      });
      onDone();
    } catch (e) {
      setError(t(`admin.errors.${errorCode(e)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-[4px] border border-line bg-surface p-3.5">
      {party ? (
        <div className="flex items-center justify-between gap-2 text-base font-medium text-ink">
          <span className="truncate">{party.name.ar}</span>
          <button
            type="button"
            className="text-sm font-bold text-link hover:underline"
            onClick={() => setParty(null)}
          >
            {t("admin.rights.change")}
          </button>
        </div>
      ) : newParty ? (
        <div className="space-y-3">
          <Field label={t("admin.rights.partyKind")}>
            <select
              className={inputClass}
              value={newParty.kind}
              onChange={(e) => setNewParty({ ...newParty, kind: e.target.value as PartyKind })}
            >
              {PARTY_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {format.label("party_kind", kind)}
                </option>
              ))}
            </select>
          </Field>
          {newParty.kind === "state_body" && (
            <Field label={t("admin.rights.stateBody")}>
              <select
                className={inputClass}
                value={newParty.stateBody}
                onChange={(e) => setNewParty({ ...newParty, stateBody: e.target.value })}
              >
                <option value="" disabled>
                  {t("admin.choose")}
                </option>
                {catalogCodes(catalogStore.get(), "state_body").map((code) => (
                  <option key={code} value={code}>
                    {format.label("state_body", code)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={t("admin.rights.partyName")}>
            <input
              className={inputClass}
              value={newParty.name}
              maxLength={200}
              onChange={(e) => setNewParty({ ...newParty, name: e.target.value })}
            />
          </Field>
        </div>
      ) : (
        <div className="space-y-2">
          <Field label={t("admin.rights.findParty")}>
            <input
              type="search"
              className={inputClass}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
          <ul className="max-h-40 divide-y divide-line overflow-y-auto rounded-[4px] border border-line bg-surface-elevated">
            {found.slice(0, 8).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setParty(p)}
                  className="w-full px-3 py-2 text-start text-sm font-medium text-ink hover:bg-surface"
                >
                  {p.name.ar}
                  <span className="ms-2 text-sm text-ink-muted">
                    {format.label("party_kind", p.kind)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="text-sm font-bold text-link hover:underline"
            onClick={() => setNewParty({ kind: "person", name: query, stateBody: "" })}
          >
            {t("admin.rights.newParty")}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label={t("admin.rights.type")}>
          <select
            className={inputClass}
            value={type}
            onChange={(e) => setType(e.target.value as RightType)}
          >
            {RIGHT_TYPES.map((code) => (
              <option key={code} value={code}>
                {format.label("right_type", code)}
              </option>
            ))}
          </select>
        </Field>
        {withShares && (
          <Field label={t("admin.rights.shares")}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={SHARES_TOTAL}
              className={inputClass}
              value={shares}
              onChange={(e) => setShares(e.target.value)}
            />
          </Field>
        )}
      </div>
      {type === "ownership" && (
        <p className="text-sm text-ink-muted">
          {t("admin.rights.free", { free: format.number(Math.max(0, free)) })}
        </p>
      )}
      {tooMany && <FormMessage tone="error">{t("admin.errors.shares_exceeded")}</FormMessage>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex gap-2">
        <Button tone="primary" onClick={save} disabled={!ready || busy}>
          {t("admin.save")}
        </Button>
        <Button onClick={onCancel}>{t("admin.cancel")}</Button>
      </div>
    </div>
  );
}
