"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { fetchHeights, heightAt, type Heights } from "@/lib/land";
import { flightOf, type Plan } from "@/lib/planner";
import { createFieldFlight, droneScale, halfFor, type FieldFlight as Flight, type FlightView } from "@/lib/three/field-flight";

/** Rise and fall inside the field, in metres. */
function relief(plan: Plan, h: Heights): number {
  const along = plan.lines.flatMap(({ a, b }) =>
    Array.from({ length: 21 }, (_, i) => heightAt(h, [a[0] + ((b[0] - a[0]) * i) / 20, a[1] + ((b[1] - a[1]) * i) / 20])));
  return Math.round(Math.max(...along) - Math.min(...along));
}

/** The last ground asked for. Changing the flying height keeps the ground, so it need not be asked for again. */
let ground: { key: string; heights: Heights } | null = null;
async function groundUnder(plan: Plan, signal: AbortSignal): Promise<Heights | null> {
  const half = halfFor(plan);
  const key = [...plan.origin, half].join();
  if (ground?.key !== key) {
    const heights = await fetchHeights(plan.origin, half, signal).catch(() => null);
    if (!heights) return null;
    ground = { key, heights };
  }
  return ground.heights;
}

export default function FieldFlight({ plan }: { plan: Plan }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const flight = useRef<Flight | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [rise, setRise] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState<FlightView>("whole");

  useEffect(() => {
    const stop = new AbortController();
    const el = host.current!;
    const slow = setTimeout(() => stop.abort(), 12_000);
    let gone = false;
    const build = async () => {
      const heights = await groundUnder(plan, stop.signal);
      if (gone) return;
      const made = await createFieldFlight(el, plan, heights, (s) => {
        setSeconds(s);
        if (s >= plan.seconds) setPlaying(false);
      });
      if (gone) return made.dispose();
      flight.current = made;
      setRise(heights ? relief(plan, heights) : null);
      setState("ready");
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true);
    };
    // The plan changes at every step of the height slider: wait until it rests.
    const rest = setTimeout(() => void build().catch(() => !gone && setState("failed")), 300);
    return () => {
      gone = true;
      clearTimeout(rest);
      clearTimeout(slow);
      setState("loading");
      setSeconds(0);
      setPlaying(false);
      stop.abort();
      flight.current?.dispose();
      flight.current = null;
    };
  }, [plan]);

  useEffect(() => flight.current?.setPlaying(playing), [playing, state]);
  useEffect(() => flight.current?.setView(view), [view, state]);

  const min = (s: number) => Math.round(s / 60);
  const clock = t("plan.3d.clock", { a: min(seconds), b: min(plan.seconds) });
  const off = state !== "ready";
  return (
    <div className="flight3d">
      <div ref={host} className="flight3d-stage" role="img" aria-label={t("plan.3d.alt")} />
      {off && <p className="flight3d-wait" role="status">{t(state === "failed" ? "plan.3d.failed" : "plan.3d.loading")}</p>}
      {!off && (
        <p className="flight3d-land">{rise === null ? t("plan.3d.flat") : t("plan.3d.relief", { n: rise })}</p>
      )}
      <div className="flight3d-bar">
        <button type="button" className="play" disabled={off} onClick={() => setPlaying((p) => !p)} aria-label={t(playing ? "plan.3d.pause" : "plan.3d.play")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{playing ? <path d="M7 5h4v14H7zM13 5h4v14h-4z" /> : <path d="M8 5l11 7-11 7z" />}</svg>
        </button>
        <input
          type="range" min={0} max={Math.round(plan.seconds)} value={Math.round(seconds)} disabled={off}
          aria-label={t("plan.3d.time")} aria-valuetext={clock}
          onChange={(e) => {
            const s = Number(e.target.value);
            setPlaying(false);
            setSeconds(s);
            flight.current?.seek(s);
          }}
        />
        <p>
          <b>{clock}</b>
          <span>{t("plan.3d.battery", { a: plan.battery[flightOf(plan)(seconds).line] + 1, b: plan.batteries })}</span>
        </p>
        <div role="group" aria-label={t("plan.view")}>
          {(["whole", "ride"] as const).map((v) => (
            <button key={v} type="button" disabled={off} aria-pressed={view === v} onClick={() => setView(v)}>{t(`plan.3d.${v}`)}</button>
          ))}
        </div>
      </div>
      <p className="note">{t("plan.3d.note", { n: droneScale(plan) })}{rise !== null && ` ${t("plan.3d.source")}`}</p>
    </div>
  );
}
