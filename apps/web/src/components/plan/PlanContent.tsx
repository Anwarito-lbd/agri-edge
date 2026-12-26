"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { NextStep } from "@/components/NextStep";
import { findPlaces, readLand, type Place } from "@/lib/land";
import {
  fromHash, HA_TO_ACRES, HEIGHT, planField, quarterAround, toHash, toKml, type LatLng, type Plan,
} from "@/lib/planner";
import { WeedPixels } from "./WeedPixels";

const Waiting = () => <div className="plan-wait" />;
const FieldMap = dynamic(() => import("./FieldMap"), { ssr: false, loading: Waiting });
const FlatFieldMap = dynamic(() => import("./FlatFieldMap"), { ssr: false, loading: Waiting });
const FieldFlight = dynamic(() => import("./FieldFlight"), { ssr: false, loading: Waiting });

/** An outline over a field in Alberta with a creek valley through it. It stands for no real farm. */
const EXAMPLE: LatLng[] = [[51.60517, -113.32174], [51.60517, -113.31059], [51.59808, -113.31059], [51.59808, -113.32174]];
const SAVED = "ae-plan";

export function PlanContent() {
  const { t, lang } = useI18n();
  const [ring, setRing] = useState<LatLng[]>(EXAMPLE);
  const [height, setHeight] = useState(HEIGHT.normal);
  const [drawing, setDrawing] = useState(false);
  const [example, setExample] = useState(true);
  const [tab, setTab] = useState<"map" | "3d">("map");
  const [view, setView] = useState<{ key: number; to: LatLng[] }>({ key: 0, to: EXAMPLE });
  const [flat, setFlat] = useState(false);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [said, setSaid] = useState("");
  const [copied, setCopied] = useState("");
  const centre = useRef<LatLng>(EXAMPLE[0]);

  const look = useCallback((to: LatLng[]) => setView((v) => ({ key: v.key + 1, to })), []);
  const onCentre = useCallback((c: LatLng) => void (centre.current = c), []);

  // A shared link wins; otherwise the field last drawn on this device.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(SAVED);
    } catch {
      // storage can be switched off; the example is fine
    }
    const found = fromHash(window.location.hash) ?? fromHash(saved ?? "");
    if (!found) return;
    /* eslint-disable react-hooks/set-state-in-effect -- the link and the storage exist only in the browser */
    setRing(found.ring);
    setHeight(found.height);
    setExample(false);
    look(found.ring);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [look]);

  const change = useCallback((next: LatLng[]) => {
    setRing(next);
    setExample(false);
    setCopied("");
  }, []);
  useEffect(() => {
    if (example || drawing || ring.length < 3) return;
    try {
      localStorage.setItem(SAVED, toHash(ring, height));
    } catch {
      // the plan still works, it is just not remembered
    }
  }, [ring, height, example, drawing]);

  const result = useMemo(() => planField(ring, height), [ring, height]);
  const plan: Plan | null = typeof result === "string" || drawing ? null : result;

  const place = (next: LatLng[]) => {
    change(next);
    setDrawing(false);
    setTab("map");
    look(next);
  };
  const go = (to: LatLng) => {
    setPlaces([]);
    setTab("map");
    setSaid(t("plan.next"));
    look([to]);
  };

  async function find(q: string) {
    if (!q) return;
    setPlaces([]);
    const land = readLand(q);
    if (land) {
      place(land.ring);
      setSaid(t("plan.find.land", { q: q.toUpperCase() }));
      return;
    }
    setSaid(t("plan.find.busy"));
    try {
      const got = await findPlaces(q, lang);
      setPlaces(got);
      setSaid(got.length ? "" : t("plan.find.none", { q }));
    } catch {
      setSaid(t("plan.find.failed"));
    }
  }

  // The search box on the homepage hands its place over in the address.
  useEffect(() => {
    const asked = /^#find=(.+)$/.exec(window.location.hash)?.[1];
    if (!asked) return;
    const q = decodeURIComponent(asked);
    window.history.replaceState(null, "", window.location.pathname);
    window.scrollTo(0, 0); // nothing on the page has that id, so the router left the scroll where it was
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address exists only in the browser
    setQuery(q);
    find(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, []);

  function here() {
    setSaid("");
    navigator.geolocation?.getCurrentPosition(
      (p) => go([p.coords.latitude, p.coords.longitude]),
      () => setSaid(t("plan.here.failed")),
      { timeout: 10_000 },
    );
  }

  async function copy() {
    const url = `${window.location.origin}/plan#${toHash(ring, height)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(t("plan.link.done"));
    } catch {
      window.history.replaceState(null, "", url);
      setCopied(t("plan.link.failed"));
    }
  }

  function download() {
    if (!plan) return;
    const kml = toKml(ring, plan, {
      name: t("plan.kml.name"), field: t("plan.kml.field"), line: t("plan.kml.line"), note: t("plan.kml.note"),
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([kml], { type: "application/vnd.google-earth.kml+xml" }));
    a.download = "arpent-field.kml";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const field = { ring, drawing, plan, view, onRing: change, onDone: () => setDrawing(false), onCentre };
  const n = (v: number, digits = 0) =>
    new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: digits }).format(v);

  return (
    <div className="v2 plan">
      <section className="plan-top">
        <div className="wrap">
          <div className="plan-head">
            <h1 className="h1">{t("plan.title")}</h1>
            <p className="lede">{t("plan.lede")}</p>
          </div>

          <div className="plan-find">
            <form onSubmit={(e) => { e.preventDefault(); find(query.trim()); }} role="search">
              <label htmlFor="plan-q">{t("plan.find")}</label>
              <div>
                <input id="plan-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-describedby="plan-hint" autoComplete="off" />
                <button type="submit" className="btn btn-navy">{t("plan.find.go")}</button>
                <button type="button" className="btn btn-secondary" onClick={here}>{t("plan.here")}</button>
              </div>
              <p id="plan-hint">{t("plan.find.hint")}</p>
            </form>
            <p className="plan-said" role="status">{said}</p>
            {places.length > 0 && (
              <ul aria-label={t("plan.find.results")}>
                {places.map((p, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => go(p.centre)}>
                      <b>{p.name}</b> <span>{p.where}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="plan-tool">
            <div className="plan-stage">
              <div className="plan-bar">
                <div className="plan-tabs" role="group" aria-label={t("plan.view")}>
                  {(["map", "3d"] as const).map((v) => (
                    <button key={v} type="button" aria-pressed={tab === v} disabled={v === "3d" && !plan} onClick={() => setTab(v)}>
                      {t(`plan.${v}`)}
                    </button>
                  ))}
                </div>
                {tab === "map" && (
                  <div className="plan-acts">
                    {drawing ? (
                      <>
                        <button type="button" onClick={() => change([...ring, centre.current])}>{t("plan.draw.add")}</button>
                        <button type="button" disabled={!ring.length} onClick={() => change(ring.slice(0, -1))}>{t("plan.draw.undo")}</button>
                        <button type="button" className="main" disabled={ring.length < 3} onClick={() => setDrawing(false)}>{t("plan.draw.done")}</button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => { change([]); setDrawing(true); }}>{t("plan.draw")}</button>
                        <button type="button" onClick={() => place(quarterAround(centre.current))}>{t("plan.quarter")}</button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {tab === "3d" && plan ? (
                <div className="fade-in"><FieldFlight plan={plan} /></div>
              ) : (
                <>
                  <div className="plan-map fade-in" role="region" aria-label={t("plan.map.label")}>
                    {flat ? <FlatFieldMap {...field} /> : <FieldMap {...field} onFail={() => setFlat(true)} />}
                    {drawing && <i className="plan-cross" aria-hidden="true" />}
                  </div>
                  <p className="note">{t(drawing ? "plan.draw.help" : example ? "plan.example" : "plan.edit.help")}</p>
                </>
              )}
            </div>

            <div className="plan-panel">
              <h2 className="sr-only">{t("plan.result")}</h2>
              {plan ? (
                <>
                  <p className="plan-acres">
                    <b>{t("plan.acres", { n: n(plan.areaHa * HA_TO_ACRES) })}</b>
                    <span>{t("plan.hectares", { n: n(plan.areaHa, 1) })}</span>
                  </p>
                  <dl>
                    <div><dt>{t("plan.time")}</dt><dd>{t("plan.time.v", { n: n(Math.max(1, plan.seconds / 60)) })}</dd></div>
                    <div><dt>{t("plan.batteries")}</dt><dd>{n(plan.batteries)}</dd></div>
                    <div><dt>{t("plan.lines")}</dt><dd>{n(plan.lines.length)}</dd></div>
                    <div><dt>{t("plan.photos")}</dt><dd>{n(plan.photos)}</dd></div>
                  </dl>
                </>
              ) : (
                <p className="plan-problem" role="status">
                  {t(typeof result === "string" ? `plan.problem.${result}` : "plan.draw.help")}
                </p>
              )}
              <div className="plan-height">
                <label htmlFor="plan-h">{t("plan.height")} <b>{t("plan.height.v", { n: height })}</b></label>
                <input id="plan-h" type="range" min={HEIGHT.min} max={HEIGHT.max} step={1} value={height}
                  aria-valuetext={t("plan.height.v", { n: height })} onChange={(e) => { setHeight(Number(e.target.value)); setCopied(""); }} />
                <p aria-hidden="true"><span>{t("plan.height.low")}</span><span>{t("plan.height.high")}</span></p>
                <div className="plan-for">
                  {([["small", HEIGHT.normal], ["after", HEIGHT.after]] as const).map(([k, m]) => (
                    <button key={k} type="button" aria-pressed={height === m} onClick={() => { setHeight(m); setCopied(""); }}>
                      {t(`plan.for.${k}`)} <b>{t("plan.height.v", { n: m })}</b>
                    </button>
                  ))}
                </div>
              </div>
              {plan && (
                <>
                  <div className="plan-weed">
                    <WeedPixels pixelCm={plan.pixelCm} label={t("plan.weed.alt", { n: Math.round(20 / plan.pixelCm) })} />
                    <div>
                      <h3>{t("plan.weed", { n: n(plan.weedCm) })}</h3>
                      <p>{t("plan.weed.d")}</p>
                    </div>
                  </div>
                  <div className="plan-save">
                    <button type="button" className="btn btn-canola" onClick={download}>{t("plan.kml")}</button>
                    <button type="button" className="btn btn-secondary" onClick={copy}>{copied || t("plan.link")}</button>
                  </div>
                </>
              )}
              <p className="note">{t("plan.fine")}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section ground" aria-labelledby="know-h">
        <div className="wrap">
          <h2 id="know-h">{t("plan.know")}</h2>
          <ul className="plan-know">
            {(["air", "est", "private"] as const).map((k) => (
              <li key={k}>
                <h3>{t(`plan.know.${k}`)}</h3>
                <p>{t(`plan.know.${k}.d`)}</p>
                {k === "air" && (
                  <a className="link-cta" href={lang === "fr" ? "https://tc.canada.ca/fr/aviation/securite-drones" : "https://tc.canada.ca/en/aviation/drone-safety"} rel="noopener noreferrer">
                    {t("plan.know.air.link")}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <NextStep after="plan" />
    </div>
  );
}
