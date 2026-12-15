"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { City, FlightMatch, Neighbourhood, Trip } from "@/lib/types";
import { dateRange, shortDate, todayISO } from "@/lib/format";
import { Avatar, ErrorNote, PrimaryButton, ScreenTitle, SectionLabel, Segmented } from "@/components/ui";
import { Sheet } from "@/components/sheet";
import { useRpc } from "@/components/person-actions";
import { CityPicker } from "@/components/city-picker";
import { AskFoButton } from "@/components/fo-concierge";

const VIS = [
  { value: "first" as const, label: "1st only" },
  { value: "fof" as const, label: "Friends of friends" },
  { value: "nobody" as const, label: "Just me" },
];
const LEGS = [
  { value: "out" as const, label: "Outbound" },
  { value: "in" as const, label: "Inbound" },
  { value: "both" as const, label: "Either" },
];
const SPACE = [
  { value: "little" as const, label: "A little extra space", hint: "a compact item no bigger than a hand" },
  { value: "some" as const, label: "Some extra space", hint: "about 1/4 of a check-in suitcase empty" },
  { value: "lot" as const, label: "A lot of extra space", hint: "half a suitcase or more empty" },
];
const SPACE_SHORT = { little: "a little space", some: "some space", lot: "a lot of space" };
const NO_DELIVERY = { dOpen: false, dLegs: "both" as "in" | "out" | "both", dLuggage: "" as "" | "yes" | "no", dSpace: "" as "" | "little" | "some" | "lot" };
type FlightInput = { no: string; date: string };
const BLANK_LEG: FlightInput = { no: "", date: "" };
const MAX_LEGS = 4;

// One column of flight inputs; a second+ flight is a connection on the same journey.
function FlightLegs({ label, placeholder, legs, fallback, onChange }: {
  label: string; placeholder: string; legs: FlightInput[]; fallback: string; onChange: (l: FlightInput[]) => void;
}) {
  const set = (i: number, patch: Partial<FlightInput>) => onChange(legs.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  return (
    <div>
      {legs.map((l, i) => (
        <div key={i} className={i ? "mt-2.5" : ""}>
          <div className="flex items-center justify-between">
            <SectionLabel>{i === 0 ? label : `Connecting flight ${i + 1}`}</SectionLabel>
            {i > 0 && (
              <button type="button" aria-label={`Remove connecting flight ${i + 1}`} onClick={() => onChange(legs.filter((_, k) => k !== i))}
                className="mb-1.5 text-[13.2px] text-faint">✕</button>
            )}
          </div>
          <input className="field" placeholder={placeholder} value={l.no} onChange={(e) => set(i, { no: e.target.value })} />
          {l.no && <input className="field mt-1.5 !h-10 !text-[14px]" type="date" aria-label={`${label} ${i + 1} date`} value={l.date || fallback} onChange={(e) => set(i, { date: e.target.value })} />}
        </div>
      ))}
      {legs.length < MAX_LEGS && legs[legs.length - 1].no && (
        <button type="button" onClick={() => onChange([...legs, { ...BLANK_LEG }])}
          className="mt-2 text-[13.8px] font-bold text-pink">+ Add connecting flight</button>
      )}
    </div>
  );
}

const normFlight = (s: string) => s.toUpperCase().replace(/\s+/g, "");
const validFlight = (s: string) => /^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$/.test(s);

export function TripsClient({ trips, matches, cities, neighbourhoods, homeCity, openAdd, presetCity, userId }: {
  trips: Trip[]; matches: FlightMatch[]; cities: City[]; neighbourhoods: Neighbourhood[];
  homeCity: string | null; openAdd: boolean; presetCity?: string; userId: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);
  const { call } = useRpc();
  const [open, setOpen] = useState(openAdd);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [cityLaunched, setCityLaunched] = useState(!!cities.find((c) => c.id === presetCity)?.is_launched);
  const [f, setF] = useState({
    city: presetCity ?? "", nb: "", from: "", to: "", vis: "fof" as Trip["visibility"], inLegs: [{ ...BLANK_LEG }] as FlightInput[], outLegs: [{ ...BLANK_LEG }] as FlightInput[], ...NO_DELIVERY,
  });
  const [edit, setEdit] = useState<{ id: string; city: string; from: string; to: string; started: boolean; inLegs: FlightInput[]; outLegs: FlightInput[] } | null>(null);
  const legsOf = (t: Trip, dir: "in" | "out"): FlightInput[] => {
    const l = t.trip_flights.filter((x) => x.direction === dir).sort((a, b) => a.leg - b.leg).map((x) => ({ no: x.flight_no, date: x.flight_date }));
    return l.length ? l : [{ ...BLANK_LEG }];
  };
  const cityName = (id: string) => cities.find((c) => c.id === id)?.name ?? id;
  const homeShort = cities.find((c) => c.id === homeCity)?.short_name ?? "Home";
  const cityShort = (id: string) => cities.find((c) => c.id === id)?.short_name ?? "";
  const legCount = trips.reduce((n, t) => n + t.trip_flights.length, 0);
  const deliveryOk = !f.dOpen || (f.dLuggage === "no" || (f.dLuggage === "yes" && !!f.dSpace));
  const canSave = f.city && f.from && f.to && f.to >= f.from && deliveryOk
    && [...f.inLegs, ...f.outLegs].every((l) => !l.no || validFlight(normFlight(l.no)));

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError("");
    const { data: trip, error } = await supabase.from("trips")
      .insert({ user_id: userId, city_id: f.city, neighbourhood_id: f.nb || null, starts_on: f.from, ends_on: f.to, visibility: f.vis,
        deliver_open: f.dOpen, deliver_legs: f.dOpen ? f.dLegs : null,
        deliver_luggage: f.dOpen ? f.dLuggage === "yes" : null, deliver_space: f.dOpen && f.dLuggage === "yes" ? f.dSpace : null })
      .select("id").single();
    if (error) { setSaving(false); return setError(error.message); }
    const toRows = (direction: "in" | "out", list: FlightInput[], fallback: string) =>
      list.filter((l) => l.no).map((l, i) => ({
        trip_id: trip.id, user_id: userId, direction, leg: i + 1, flight_no: normFlight(l.no), flight_date: l.date || fallback,
      }));
    const legs = [...toRows("in", f.inLegs, f.from), ...toRows("out", f.outLegs, f.to)];
    if (legs.length) {
      const { error } = await supabase.from("trip_flights").insert(legs);
      if (error) { setSaving(false); return setError(error.message); }
    }
    setSaving(false);
    setOpen(false);
    setF({ city: "", nb: "", from: "", to: "", vis: "fof", inLegs: [{ ...BLANK_LEG }], outLegs: [{ ...BLANK_LEG }], ...NO_DELIVERY });
    router.replace("/trips");
    router.refresh();
  }

  async function remove(id: string) {
    if (!confirm("Remove this trip?")) return;
    await supabase.from("trips").delete().eq("id", id);
    router.refresh();
  }

  // Setting dates on a live trip also answers its "Visiting …?" question.
  async function saveDates() {
    if (!edit) return;
    setSaving(true);
    setError("");
    const { error } = await supabase.from("trips")
      .update({ starts_on: edit.from, ends_on: edit.to, live_asked: true }).eq("id", edit.id);
    if (error) { setSaving(false); return setError(error.message); }
    // Replace the flights wholesale: simplest way to handle added, removed and changed legs.
    const { error: delErr } = await supabase.from("trip_flights").delete().eq("trip_id", edit.id);
    if (delErr) { setSaving(false); return setError(delErr.message); }
    const toRows = (direction: "in" | "out", list: FlightInput[], fallback: string) =>
      list.filter((l) => l.no).map((l, i) => ({
        trip_id: edit.id, user_id: userId, direction, leg: i + 1, flight_no: normFlight(l.no), flight_date: l.date || fallback,
      }));
    const legs = [...toRows("in", edit.inLegs, edit.from), ...toRows("out", edit.outLegs, edit.to)];
    if (legs.length) {
      const { error: insErr } = await supabase.from("trip_flights").insert(legs);
      if (insErr) { setSaving(false); return setError(insErr.message); }
    }
    setSaving(false);
    setEdit(null);
    router.refresh();
  }
  const today = todayISO();
  const canSaveDates = !!edit && !!edit.from && !!edit.to && edit.to >= edit.from && edit.to >= today
    && (edit.started ? edit.from <= today : edit.from >= today)
    && [...edit.inLegs, ...edit.outLegs].every((l) => !l.no || validFlight(normFlight(l.no)));

  async function setVisibility(id: string, vis: Trip["visibility"]) {
    await supabase.from("trips").update({ visibility: vis }).eq("id", id);
    router.refresh();
  }

  const [d, setD] = useState({ from: "", to: "", by: "", after: "", flex: false, item: "", scope: "network" as "network" | "circle" });
  const [searching, setSearching] = useState(false);
  const [dError, setDError] = useState("");
  const [noMatch, setNoMatch] = useState(false);
  const canSearch = !!d.from && !!d.to && d.from !== d.to && !!d.by && d.by >= todayISO() && (!d.flex || (!!d.after && d.after <= d.by));

  async function findCarrier() {
    if (!canSearch) return;
    setSearching(true);
    setDError("");
    setNoMatch(false);
    const { data, error } = await supabase.rpc("request_delivery", { p_from: d.from, p_to: d.to, p_by: d.by, p_scope: d.scope, p_after: d.flex ? d.after : null });
    setSearching(false);
    if (error) return setDError(error.message);
    if (!data) return setNoMatch(true);
    const what = d.item.trim() ? `a small package of ${d.item.trim()}` : "a small package";
    const draft = `Hey! I have ${what} I need from ${cityName(d.from)}... in exchange for your help I'll take you out for dinner or Venmo you $[amount]!`;
    router.push(`/chat/${(data as { chat: string }).chat}?${new URLSearchParams({ draft })}`);
  }

  async function sayHi(m: FlightMatch) {
    const chat = await call<string>("open_direct_chat", { p_other: m.person.id });
    if (chat) {
      await call("send_message", { p_chat: chat, p_body: `Just saw we're both on ${m.flight_no} on ${shortDate(m.flight_date)} — small world!` });
      router.push(`/chat/${chat}`);
    }
  }

  return (
    <>
      <ScreenTitle right={<button type="button" onClick={() => setOpen(true)} className="rounded-full bg-pink px-[13px] py-2 text-[15px] font-bold text-ink">+ Add trip</button>}>
        Trips &amp; Deliveries
      </ScreenTitle>
      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-5 pt-2.5 pb-4">
        {trips.map((t) => {
          const now = t.starts_on <= todayISO();
          return (
            <div key={t.id} className="rounded-[18px] border-[1.5px] border-line bg-card px-[15px] py-3.5">
              <div className="flex items-baseline gap-2">
                <div className="min-w-0 flex-1 font-display text-[24px] leading-none">{cityName(t.city_id)}</div>
                <div className="text-[14.4px] whitespace-nowrap text-muted">{now ? `now · until ${shortDate(t.ends_on)}` : dateRange(t.starts_on, t.ends_on)}</div>
                <button type="button" aria-label="Remove trip" onClick={() => remove(t.id)} className="flex h-[22px] w-[22px] items-center justify-center text-[13.2px] text-faint">✕</button>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                {t.from_live && <div className="min-w-0 flex-1 text-[13.8px] text-faint">📍 Started by live distance · ends when you leave</div>}
                <button type="button" onClick={() => { setError(""); setEdit({ id: t.id, city: cityName(t.city_id), from: t.starts_on, to: t.ends_on, started: now, inLegs: legsOf(t, "in"), outLegs: legsOf(t, "out") }); }}
                  className="ml-auto rounded-full border-[1.5px] border-line bg-well px-2.5 py-1 text-[13.8px] font-bold text-soft">Edit trip</button>
              </div>
              {[...t.trip_flights].sort((a, b) => a.direction.localeCompare(b.direction) || a.leg - b.leg).map((leg) => {
                const pax = matches.filter((m) => m.flight_id === leg.id);
                const same = t.trip_flights.filter((x) => x.direction === leg.direction);
                const multi = same.length > 1;
                const from = multi ? "" : leg.direction === "in" ? homeShort : cityShort(t.city_id);
                const to = multi ? "" : leg.direction === "in" ? cityShort(t.city_id) : homeShort;
                return (
                  <div key={leg.id}>
                    {leg.leg === 1 && (
                      <div className="mt-[11px] text-[13.2px] font-bold tracking-[.05em] text-pink uppercase">
                        {leg.direction === "in" ? `Inbound · to ${cityName(t.city_id)}` : `Outbound · from ${cityName(t.city_id)}`}
                        {multi && ` · ${same.length} flights`}
                      </div>
                    )}
                    <div className="mt-1.5 rounded-[14px] border-[1.5px] border-dashed border-[#3a352e] bg-well px-[13px] py-3">
                      <div className="text-[13.2px] font-bold tracking-[.05em] text-muted uppercase">{multi && `${leg.leg}. `}Flight {leg.flight_no} · {shortDate(leg.flight_date)}</div>
                      <div className="mt-2 flex items-center gap-2.5">
                        <div className="font-display text-[30px] leading-none tracking-[1px]">{from}</div>
                        <div className="flex flex-1 items-center gap-1.5">
                          <span className="h-0 flex-1 border-t-[1.5px] border-dashed border-[#4d4740]" /><span className="text-[15.6px] text-pink">✈</span><span className="h-0 flex-1 border-t-[1.5px] border-dashed border-[#4d4740]" />
                        </div>
                        <div className="font-display text-[30px] leading-none tracking-[1px]">{to}</div>
                      </div>
                    </div>
                    {pax.length > 0 ? (
                      <div className="mt-3">
                        <div className="mb-2 text-[15px] font-bold text-pink">{pax.length} from your circles on this flight</div>
                        {pax.map((m) => (
                          <div key={m.person.id} className="flex items-center gap-2.5 py-1">
                            <Link href={`/people/${m.person.id}`}><Avatar id={m.person.id} name={m.person.name} src={m.person.avatar_url} size={34} /></Link>
                            <Link href={`/people/${m.person.id}`} className="min-w-0 flex-1">
                              <div className="text-[16.2px] font-semibold">{m.person.name}</div>
                              <div className="text-[13.2px] text-muted">{m.person.degree === 1 ? "1st degree" : `2nd degree${m.person.via ? ` · via ${m.person.via}` : ""}`}</div>
                            </Link>
                            <button type="button" onClick={() => sayHi(m)} className="rounded-full border-[1.5px] border-plum-line bg-plum px-3 py-[7px] text-[14.4px] font-bold text-pink">Say hi</button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-[11px] text-[14.4px] text-muted">No one in your circles has shared this flight yet.</div>
                    )}
                  </div>
                );
              })}
              {t.deliver_open && (
                <div className="mt-3 text-[14.4px] text-muted">
                  📦 Open to carrying a package · {t.deliver_legs === "both" ? "either flight" : t.deliver_legs === "in" ? "inbound" : "outbound"}
                  {t.deliver_space ? ` · ${SPACE_SHORT[t.deliver_space]}` : " · hand luggage only"}
                </div>
              )}
              <div className="mt-3 flex items-center gap-2">
                <span className="text-[13.2px] font-bold tracking-[.05em] text-muted uppercase">Visible to</span>
                <select value={t.visibility} onChange={(e) => setVisibility(t.id, e.target.value as Trip["visibility"])}
                  className="rounded-lg border-[1.5px] border-line bg-well px-2 py-1 text-[14.4px] text-soft">
                  {VIS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                </select>
                <div className="flex-1" />
                <Link href={`/nearby?trip=${t.id}`} className="text-[15px] font-bold text-pink">See who&apos;s there ›</Link>
              </div>
            </div>
          );
        })}
        {trips.length === 0 && (
          <button type="button" onClick={() => setOpen(true)}
            className="rounded-2xl border-[1.5px] border-dashed border-[#3a352e] px-4 py-[22px] text-center text-[15.6px] leading-normal text-muted">
            Add an upcoming trip to see who you know there — and which friends and friends of friends are on your flight.
          </button>
        )}
        <div className="text-[13.8px] leading-normal text-faint">
          Flight matches only show people in your circles who&apos;ve added the same flight on the same day, and whose trip you&apos;re allowed to see.
          Seat numbers are never collected. {legCount === 0 && trips.length > 0 && "Add flight numbers to a trip to check for matches."}
        </div>

        <div className="mt-3 rounded-[18px] border-[1.5px] border-line bg-card px-[15px] py-3.5">
          <div className="font-display text-[24px] leading-none">Deliveries</div>
          <div className="mt-2 text-[15px] leading-normal text-muted">
            Need a small package that might fit in someone&apos;s luggage? Connect to someone on the Friend Flower network who might have space in their luggage to bring you their package on their next trip to your city
          </div>
          <SectionLabel className="mt-3.5">Coming from</SectionLabel>
          <CityPicker value={d.from} cities={cities} placeholder="Which city is the package in?"
            onChange={(c) => { setD({ ...d, from: c.id }); setNoMatch(false); }} />
          <SectionLabel className="mt-3">Needs to be sent to</SectionLabel>
          <CityPicker value={d.to} cities={cities} placeholder="Which city does it need to reach?"
            onChange={(c) => { setD({ ...d, to: c.id }); setNoMatch(false); }} />
          <SectionLabel className="mt-3">{d.flex ? "Needs to arrive between" : "Needs to arrive by"}</SectionLabel>
          {d.flex ? (
            <div className="grid grid-cols-2 gap-2.5">
              <input className="field" type="date" aria-label="Arrive no earlier than" value={d.after} min={todayISO()}
                onChange={(e) => { setD({ ...d, after: e.target.value, by: d.by && d.by < e.target.value ? e.target.value : d.by }); setNoMatch(false); }} />
              <input className="field" type="date" aria-label="Arrive no later than" value={d.by} min={d.after || todayISO()}
                onChange={(e) => { setD({ ...d, by: e.target.value }); setNoMatch(false); }} />
            </div>
          ) : (
            <input className="field" type="date" aria-label="Arrive by" value={d.by} min={todayISO()}
              onChange={(e) => { setD({ ...d, by: e.target.value }); setNoMatch(false); }} />
          )}
          <label className="mt-2 flex items-center gap-2 text-[15px] text-soft">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-pink)]" checked={d.flex}
              onChange={(e) => { setD({ ...d, flex: e.target.checked, after: "" }); setNoMatch(false); }} />
            My dates are flexible
          </label>
          <SectionLabel className="mt-3">What is it? (optional)</SectionLabel>
          <input className="field" placeholder="e.g. jewellery" maxLength={60} value={d.item} onChange={(e) => setD({ ...d, item: e.target.value })} />
          {d.from && d.from === d.to && <div className="mt-1.5 text-[13.8px] text-faint">Pick two different cities.</div>}
          <SectionLabel className="mt-3">Search</SectionLabel>
          <Segmented value={d.scope} options={[{ value: "network", label: "Whole network" }, { value: "circle", label: "My circles only" }]}
            onChange={(scope) => { setD({ ...d, scope }); setNoMatch(false); }} />
          <ErrorNote>{dError}</ErrorNote>
          {noMatch && (
            <div className="mt-3 rounded-xl bg-well px-3 py-2.5 text-[15px] leading-snug text-muted">
              {d.scope === "circle" ? "No one in your circles has a trip that fits yet. Try a later date, or search the whole network." : "No one on the network has a trip that fits yet. Try a later date — new trips are added all the time."}
            </div>
          )}
          <PrimaryButton className="mt-4" disabled={!canSearch || searching} onClick={findCarrier}>{searching ? "searching the network…" : "find someone"}</PrimaryButton>
          <div className="mt-2 text-[13.2px] leading-normal text-faint">
            We search {d.scope === "circle" ? "people in your circles" : "everyone on Friend Flower"} who&apos;ve said they&apos;re open to carrying a package, then open a chat with the best match. Only people who opted in on a trip can be found.
          </div>
        </div>

        <div className="mt-1">
          <AskFoButton />
        </div>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title="Add a trip">
        <SectionLabel className="mt-4">City</SectionLabel>
        <CityPicker value={f.city} cities={cities} exclude={homeCity} placeholder="Where are you going?"
          onChange={(c) => { setF({ ...f, city: c.id, nb: "" }); setCityLaunched(c.launched); }} />
        {f.city && !cityLaunched && (
          <div className="mt-1.5 text-[13.8px] leading-snug text-faint">
            No live map there yet. Friends will still see you&apos;re in this city on their World page.
          </div>
        )}
        {neighbourhoods.some((n) => n.city_id === f.city) && (
          <select className="field mt-2" value={f.nb} onChange={(e) => setF({ ...f, nb: e.target.value })}>
            <option value="">Staying in… (optional)</option>
            {neighbourhoods.filter((n) => n.city_id === f.city).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
        )}
        <SectionLabel className="mt-3.5">Dates</SectionLabel>
        <div className="grid grid-cols-2 gap-2.5">
          <input className="field" type="date" aria-label="Arriving" value={f.from} min={todayISO()} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to && f.to < e.target.value ? e.target.value : f.to })} />
          <input className="field" type="date" aria-label="Leaving" value={f.to} min={f.from || todayISO()} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </div>
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <FlightLegs label="Inbound flight" placeholder="e.g. UA 837" legs={f.inLegs} fallback={f.from}
            onChange={(inLegs) => setF({ ...f, inLegs })} />
          <FlightLegs label="Outbound flight" placeholder="e.g. UA 838" legs={f.outLegs} fallback={f.to}
            onChange={(outLegs) => setF({ ...f, outLegs })} />
        </div>
        <div className="mt-1.5 text-[13.2px] text-faint">Flights are optional. Got a connection? Tap + Add connecting flight. We&apos;ll check whether anyone in your circles is on the same one.</div>
        <SectionLabel className="mt-3.5">Help with a delivery? (optional)</SectionLabel>
        <label className="flex items-start gap-2.5 text-[15.6px] leading-snug text-soft">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-pink)]" checked={f.dOpen}
            onChange={(e) => setF({ ...f, dOpen: e.target.checked })} />
          <span>I&apos;m open to helping another Friend Flower member deliver a small package on this trip</span>
        </label>
        {f.dOpen && (
          <div className="mt-2.5 rounded-xl bg-well px-3 py-3">
            <SectionLabel>On which flight?</SectionLabel>
            <Segmented value={f.dLegs} options={LEGS} onChange={(dLegs) => setF({ ...f, dLegs })} />
            <SectionLabel className="mt-3">Are you checking in luggage?</SectionLabel>
            <Segmented value={f.dLuggage || ("" as "yes" | "no")} options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] as { value: "yes" | "no"; label: string }[]}
              onChange={(dLuggage) => setF({ ...f, dLuggage, dSpace: dLuggage === "no" ? "" : f.dSpace })} />
            {f.dLuggage === "yes" && (
              <div className="mt-2.5 flex flex-col gap-1.5">
                {SPACE.map((o) => (
                  <button key={o.value} type="button" onClick={() => setF({ ...f, dSpace: o.value })}
                    className={`rounded-xl border-[1.5px] px-3 py-2 text-left ${f.dSpace === o.value ? "border-pink bg-plum" : "border-line"}`}>
                    <div className="text-[15.6px] font-bold text-soft">{o.label}</div>
                    <div className="text-[13.8px] text-muted">({o.hint})</div>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-2.5 text-[13.2px] leading-normal text-faint">
              Members searching for a delivery can find this trip even if it&apos;s set to &ldquo;Just me&rdquo;. They&apos;ll message you first; you choose what to carry.
            </div>
          </div>
        )}
        <SectionLabel className="mt-3.5">Who can see this trip</SectionLabel>
        <Segmented value={f.vis} options={VIS} onChange={(vis) => setF({ ...f, vis })} />
        <ErrorNote>{error}</ErrorNote>
        <PrimaryButton className="mt-4" disabled={!canSave || saving} onClick={save}>{saving ? "saving…" : "add trip"}</PrimaryButton>
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit ? `Edit ${edit.city} trip` : ""}>
        <SectionLabel className="mt-4">Dates</SectionLabel>
        {edit && (
          <div className="grid grid-cols-2 gap-2.5">
            <input className="field" type="date" aria-label={edit.started ? "Arrived" : "Arriving"} value={edit.from}
              min={edit.started ? undefined : today} max={edit.started ? today : undefined}
              onChange={(e) => setEdit({ ...edit, from: e.target.value, to: edit.to < e.target.value ? e.target.value : edit.to })} />
            <input className="field" type="date" aria-label="Leaving" value={edit.to} min={edit.from > today ? edit.from : today}
              onChange={(e) => setEdit({ ...edit, to: e.target.value })} />
          </div>
        )}
        {edit && (
          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <FlightLegs label="Inbound flight" placeholder="e.g. UA 837" legs={edit.inLegs} fallback={edit.from}
              onChange={(inLegs) => setEdit({ ...edit, inLegs })} />
            <FlightLegs label="Outbound flight" placeholder="e.g. UA 838" legs={edit.outLegs} fallback={edit.to}
              onChange={(outLegs) => setEdit({ ...edit, outLegs })} />
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
        <PrimaryButton className="mt-4" disabled={!canSaveDates || saving} onClick={saveDates}>{saving ? "saving…" : "save trip"}</PrimaryButton>
      </Sheet>
    </>
  );
}
