"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { CirclePerson, Units } from "@/lib/types";
import type { Lens } from "@/lib/whereabouts";
import { dateRange, degreeWord, gradientFor, initials, liveDistanceLabel, shortDate } from "@/lib/format";
import { Flower, Pill, PrimaryButton } from "@/components/ui";
import { Sheet } from "@/components/sheet";
import { turnOnLiveDistance } from "@/components/live-location";
import { supabaseBrowser } from "@/lib/supabase/client";

const FILTERS = ["Nearby", "Online", "1st degree", "2nd degree", "Travellers"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_TIPS: Record<Filter, string> = {
  "Nearby": "See all friends and friends of friends in your current city",
  "Online": "See friends and friends of friends in your current city who are online right now",
  "1st degree": "See only your direct friends in your current city",
  "2nd degree": "See friends of your friends in your current city — one introduction away",
  "Travellers": "See friends and friends of friends who are visiting your current city",
};
const EXTRAS = ["Saved friends", "Verified", "Same school", "Leaving soon"] as const;

export function NearbyGrid({ people, error, me, units, lens, lenses, footer, offerLive }: {
  people: CirclePerson[]; error?: string; me: { id: string; name: string; avatar: string | null }; units: Units;
  offerLive?: boolean;
  lens: Lens; lenses: Lens[]; footer: ReactNode;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("Nearby");
  const [extras, setExtras] = useState<string[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [travelOpen, setTravelOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  const soon = new Date(); soon.setDate(soon.getDate() + 3);
  const soonISO = soon.toISOString().slice(0, 10);
  const shown = people
    .filter((p) => filter === "Nearby" || (filter === "Online" ? p.online : filter === "1st degree" ? p.degree === 1
      : filter === "2nd degree" ? p.degree === 2 : p.presence === "visiting"))
    .filter((p) => extras.every((x) =>
      x === "Saved friends" ? p.is_friend : x === "Verified" ? p.verified : x === "Same school" ? p.via_kind === "school"
        : p.presence === "visiting" && !!p.ends_on && p.ends_on <= soonISO));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-3 px-5 pt-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-[30px] leading-[1.1]">{lens.cityName}</h1>
            <Flower />
          </div>
        </div>
        <button type="button" onClick={() => setTravelOpen(true)}
          className="rounded-full border-[1.5px] border-line bg-card px-3 py-2 text-[14.4px] font-semibold whitespace-nowrap text-soft hover:border-[#5a534b]">
          ✈ Travelling
        </button>
      </div>


      {offerLive && <LiveOffer myId={me.id} />}

      <div className="relative flex-none">
        <div ref={rowRef} className="flex gap-[7px] overflow-x-auto px-5 pt-[11px] pb-[9px]">
          {FILTERS.map((f) => <Pill key={f} on={filter === f} onClick={() => setFilter(f)}>{f}</Pill>)}
          <Pill on={moreOpen || extras.length > 0} onClick={() => setMoreOpen(!moreOpen)}>
            {extras.length ? `Filters · ${extras.length}` : "Filters"} <span className="text-[10.8px] opacity-80">▾</span>
          </Pill>
        </div>
        <FilterTip rowRef={rowRef} index={FILTERS.indexOf(filter)} filter={filter} />
      </div>
      {moreOpen && (
        <div className="mx-5 mb-2.5 rounded-2xl border-[1.5px] border-line bg-card px-3.5 py-[13px]">
          <div className="text-[13.2px] font-bold tracking-[.06em] text-muted uppercase">More filters</div>
          <div className="mt-[11px] flex flex-wrap gap-[7px]">
            {EXTRAS.map((x) => (
              <Pill key={x} on={extras.includes(x)} onClick={() => setExtras(extras.includes(x) ? extras.filter((e) => e !== x) : [...extras, x])}>{x}</Pill>
            ))}
          </div>
          <button type="button" onClick={() => setExtras([])} className="mt-[11px] text-[14.4px] font-semibold text-pink">
            {extras.length ? `Clear ${extras.length} filter${extras.length > 1 ? "s" : ""}` : "Pick any that apply"}
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
        {error && <div className="mb-3 text-[15px] text-plum-text">{error}</div>}
        {/* Square, rounded tiles that touch side to side; a small flower sits in the notch where neighbouring corners meet. */}
        <div className="grid grid-cols-3 gap-x-0 gap-y-3">
          {[
            <Link key="me" href={`/people/${me.id}`} className="absolute inset-0 overflow-hidden rounded-[24px] shadow-[inset_0_0_0_2.5px_var(--color-pink)]"
              style={{ background: gradientFor(me.id) }}>
              <TileImage src={me.avatar} name={me.name} />
              <span className="absolute top-2.5 right-2.5 rounded-full bg-pink px-[7px] py-[3px] text-[11.4px] font-bold text-ink">Edit</span>
              <TileFooter name="You" tag={lens.kind === "home" ? "Living here" : "Visiting"} tagColor="#8a3a57" />
            </Link>,
            ...shown.map((p) => (
              <Link key={p.uid} href={`/people/${p.uid}`} className="absolute inset-0 overflow-hidden rounded-[24px]"
                style={{ background: gradientFor(p.uid) }}>
                <TileImage src={p.avatar_url} name={p.name} />
                {p.degree === 1 && (
                  <Flower size={19} stroke="#fff" strokeWidth={4.2} className="absolute top-2.5 left-2.5 drop-shadow" />
                )}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
                  {p.online && <span className="h-[9px] w-[9px] rounded-full border-2 border-white/90 bg-online" />}
                  <span className="rounded-full bg-[rgba(28,23,19,.5)] px-1.5 py-[3px] text-[11.4px] font-bold text-white">
                    {degreeWord(p.degree)}{p.verified ? " ✓" : ""}
                  </span>
                </div>
                <TileFooter name={p.first_name}
                  tag={p.presence === "visiting" ? `Until ${shortDate(p.ends_on)}` : "Local"}
                  tagColor={p.presence === "visiting" ? "#8a5418" : "#2f6b4c"}
                  dist={p.distance_live ? liveDistanceLabel(p.distance_mi, units) : null} />
              </Link>
            )),
          ].map((tile, i, all) => (
            <div key={tile.key} className="relative aspect-square">
              {tile}
              {i % 3 < 2 && i < all.length - 1 && (
                <>
                  <SeamFlower className="top-[3px]" />
                  <SeamFlower className="bottom-[3px]" />
                </>
              )}
            </div>
          ))}
        </div>

        {people.length === 0 && !error && (
          <div className="mt-3 rounded-2xl border-[1.5px] border-plum-line bg-plum p-[15px]">
            <div className="text-[17.4px] font-semibold">Your flower is still a bud</div>
            <div className="mt-1 text-[14.4px] leading-snug text-plum-text">
              Nobody in your friend flower circle with live distance on is in {lens.cityName} {lens.kind === "trip" ? "during your trip" : "right now"}.
              Nearby only shows people who share their live distance. Sync your contacts or invite a few friends — their friends appear here too.
            </div>
            <PrimaryButton href="/connect" className="mt-3 !h-[46px] !text-[20px]">find your friends</PrimaryButton>
          </div>
        )}
        {people.length > 0 && shown.length === 0 && (
          <div className="py-6 text-center text-[15px] text-muted">No one matches those filters.</div>
        )}
        {footer}
      </div>

      <Sheet open={travelOpen} onClose={() => setTravelOpen(false)} title="Look ahead">
        <div className="mt-1.5 text-[15.6px] leading-normal text-muted">
          See a city&apos;s circle before you fly. Add a trip to look ahead at a new city.
        </div>
        <div className="mt-3.5 flex flex-col gap-2">
          {lenses.map((l) => {
            const active = l.cityId === lens.cityId && l.tripId === lens.tripId;
            return (
              <button key={l.tripId ?? "home"} type="button"
                onClick={() => { setTravelOpen(false); router.push(l.kind === "home" ? "/nearby" : `/nearby?trip=${l.tripId}`); }}
                className={`flex items-center gap-3 rounded-[15px] border-[1.5px] bg-card px-3.5 py-3 text-left ${active ? "border-pink" : "border-line"}`}>
                <span className="text-[18px]">{l.kind === "home" ? "📍" : "✈"}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[17.4px] font-semibold">{l.cityName}</div>
                  <div className="text-[13.8px] text-muted">{l.kind === "home" ? "Where you live" : dateRange(l.from, l.to)}</div>
                </div>
                {!l.isLaunched && <span className="rounded-full bg-gold-bg px-2 py-0.5 text-[12.6px] font-bold text-gold">no live map yet</span>}
              </button>
            );
          })}
          <Link href="/trips?add=1" className="rounded-[15px] border-[1.5px] border-dashed border-[#3a352e] px-3.5 py-3 text-center text-[15.6px] font-semibold text-pink">
            + Add a trip
          </Link>
        </div>
      </Sheet>
    </div>
  );
}

const LIVE_OFFER_KEY = "ff_live_offer_dismissed";
const noSubscribe = () => () => {};
const offerDismissed = () => {
  try { return localStorage.getItem(LIVE_OFFER_KEY) === "1"; } catch { return false; }
};

function LiveOffer({ myId }: { myId: string }) {
  const router = useRouter();
  const saved = useSyncExternalStore(noSubscribe, offerDismissed, () => true);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (saved || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(LIVE_OFFER_KEY, "1"); } catch {}
  };
  const turnOn = async () => {
    setBusy(true);
    const err = await turnOnLiveDistance(supabaseBrowser(), myId);
    setBusy(false);
    if (err) return setError(err);
    router.refresh();
  };

  return (
    <div className="mx-5 mt-2.5 rounded-xl border-[1.5px] border-plum-line bg-plum px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <span className="text-[18px]">📍</span>
        <span className="flex-1 text-[15px] leading-snug text-[#f3d6df]">
          See exactly how far away your circle is. Turn on live distance — they see how far you are, never where.
        </span>
      </div>
      {error && <div className="mt-1.5 text-[13.8px] leading-snug text-plum-text">{error}</div>}
      <div className="mt-2 flex gap-3 pl-[25px]">
        <button type="button" disabled={busy} onClick={turnOn} className="text-[15px] font-bold text-pink disabled:opacity-60">
          {busy ? "Finding you…" : "Turn on"}
        </button>
        <button type="button" onClick={dismiss} className="text-[15px] font-semibold text-muted">Not now</button>
      </div>
    </div>
  );
}

const TIP_KEY = "ff_filter_tips_dismissed";
const TIP_MAX_WIDTH = 330;
const TIP_GAP = 9;
const readTips = () => {
  try { return localStorage.getItem(TIP_KEY) ?? "[]"; } catch { return "[]"; }
};
/** Height of the phone's status bar / notch area, so the bubble never slides under it. */
const safeTop = () => {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;visibility:hidden;padding-top:env(safe-area-inset-top)";
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return px;
};

type TipPos = { left: number; top: number; width: number; tail: number; below: boolean };

/**
 * A see-through speech bubble above and just right of the selected filter, explaining what it shows.
 * If there isn't room above (under the status bar), it drops just below the filter row instead. Each can be closed for good.
 */
function FilterTip({ rowRef, index, filter }: { rowRef: RefObject<HTMLDivElement | null>; index: number; filter: Filter }) {
  const saved = useSyncExternalStore(noSubscribe, readTips, () => JSON.stringify(FILTERS));
  const [closed, setClosed] = useState<string[]>([]);
  const [pos, setPos] = useState<TipPos | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  let dismissed: string[] = [];
  try { dismissed = JSON.parse(saved); } catch {}
  const hidden = dismissed.includes(filter) || closed.includes(filter);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || hidden) return;
    const place = () => {
      const chip = row.children[index] as HTMLElement | undefined;
      const tip = tipRef.current;
      if (!chip || !tip) return;
      const width = Math.min(TIP_MAX_WIDTH, row.clientWidth - 24);
      tip.style.width = `${width}px`;
      const height = tip.offsetHeight;
      const anchor = chip.offsetLeft - row.scrollLeft + chip.offsetWidth * 0.6;
      const left = Math.max(12, Math.min(anchor - 18, row.clientWidth - width - 12));
      const aboveTop = chip.offsetTop - TIP_GAP - height;
      const below = row.getBoundingClientRect().top + aboveTop < safeTop() + 6;
      setPos({
        left, width, below,
        top: below ? chip.offsetTop + chip.offsetHeight + TIP_GAP : aboveTop,
        tail: Math.max(14, Math.min(anchor - left, width - 24)),
      });
    };
    place();
    row.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => { row.removeEventListener("scroll", place); window.removeEventListener("resize", place); };
  }, [rowRef, index, hidden, filter]);

  if (hidden) return null;
  const close = () => {
    setClosed([...closed, filter]);
    try { localStorage.setItem(TIP_KEY, JSON.stringify([...new Set([...dismissed, filter])])); } catch {}
  };

  return (
    <div ref={tipRef} role="note" className="absolute z-20"
      style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { visibility: "hidden", left: 0, top: 0 }}>
      <div className="relative flex items-start gap-1.5 rounded-xl border-[1.5px] border-plum-line bg-[rgba(42,31,39,.78)] py-2 pr-1.5 pl-3 shadow-[0_6px_18px_rgba(0,0,0,.35)] backdrop-blur-md">
        <span className="flex-1 text-[13.8px] leading-snug text-[#f3d6df]">{FILTER_TIPS[filter]}</span>
        <button type="button" onClick={close} aria-label={`Close ${filter} tip`}
          className="-mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full text-[15px] leading-none text-plum-text hover:bg-white/10 hover:text-white">
          ✕
        </button>
        {pos && (
          <svg aria-hidden width="14" height="8" viewBox="0 0 14 8"
            className={`absolute ${pos.below ? "-top-[8px] rotate-180" : "-bottom-[8px]"}`} style={{ left: pos.tail - 7 }}>
            <path d="M0 0 L7 7 L14 0" fill="rgba(42,31,39,.78)" stroke="var(--color-plum-line)" strokeWidth="1.5" />
          </svg>
        )}
      </div>
    </div>
  );
}

/** A tiny flower tucked into the notch between two neighbouring tiles' rounded corners (centred on the shared edge). */
function SeamFlower({ className }: { className: string }) {
  return <Flower size={16} strokeWidth={4.6} className={`pointer-events-none absolute -right-[8px] z-10 ${className}`} />;
}

function TileImage({ src, name }: { src: string | null; name: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="absolute inset-0 h-full w-full bg-white object-cover" />
  ) : (
    <div className="absolute inset-0 flex items-center justify-center pb-4 font-display text-[32px] text-white/90">{initials(name)}</div>
  );
}

function TileFooter({ name, tag, tagColor, dist }: { name: string; tag: string; tagColor: string; dist?: string | null }) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 bg-gradient-to-b from-transparent to-[rgba(24,19,15,.66)] px-2 pt-[18px] pb-[7px]">
      <div className="truncate text-[15.6px] leading-[1.1] font-semibold text-white">{name}</div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="rounded-full bg-white/95 px-[5px] py-0.5 text-[11.4px] font-bold" style={{ color: tagColor }}>{tag}</span>
        {dist && <span className="text-[12px] text-white/90">{dist}</span>}
      </div>
    </div>
  );
}
