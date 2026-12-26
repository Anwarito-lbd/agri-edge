"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { OpsEmptyState } from "@/components/ops/OpsEmptyState";
import { DemoTag, OpsPageHead, RefreshButton } from "@/components/ops/OpsPageHead";
import { OpsMapLazy } from "@/components/ops/OpsMapLazy";
import { OpsScrubber, useScenarioClock } from "@/components/ops/OpsScrubber";
import { useOpsStatus } from "@/components/ops/OpsShell";
import { SprayCheck, SprayMark } from "@/components/ops/SprayCheck";
import type { Key } from "@/lib/i18n";
import {
  colourFor,
  describe,
  isGrouped,
  LAYER_IDS,
  mergeLayers,
  SPRAY_LOOK,
  SPRAY_ORDER,
  stripTimestamps,
  type LayerId,
  type LayerSources,
} from "@/lib/map-layers";
import { isDemo, opsGet } from "@/lib/ops-api";
import { detectionShowAt, SCENARIO_TOTAL, surveyAt } from "@/lib/ops-scenario";
import type { FeatureCollection, FieldProfile, SprayReport } from "@/lib/ops-types";

const LAYER_LABEL: Record<LayerId, Key> = {
  farm: "map.fields",
  detections: "map.detections",
  satellite: "map.satellite",
  prescription: "map.prescription",
  spray: "map.spray",
};

type WithGeo = { geojson?: FeatureCollection; simulation?: boolean };
type Features = { features?: FeatureCollection["features"]; total?: number; simulation?: boolean; demo?: boolean };

function asCollection(data: Features | undefined): FeatureCollection | null {
  return data?.features ? { type: "FeatureCollection", features: data.features, total: data.total } : null;
}

function OpsMapInner() {
  const { t, say } = useI18n();
  const params = useSearchParams();
  const rx = params.get("rx");
  const { offline, demo: shellDemo, refreshStatus } = useOpsStatus();
  const clock = useScenarioClock(params.get("t"));

  const [fields, setFields] = useState<FieldProfile[]>([]);
  const [chosenField, setChosenField] = useState<string>(params.get("field") ?? "");
  const [sources, setSources] = useState<LayerSources>({});
  // On a crowded farm, what the station sent for the part of the map on screen: smaller groups, or single weeds.
  const [closeUp, setCloseUp] = useState<FeatureCollection | null>(null);
  const viewAsked = useRef(0);
  const [visible, setVisible] = useState<Set<LayerId>>(
    () => new Set<LayerId>(rx ? ["farm", "prescription"] : ["farm", "detections", "satellite"]),
  );
  const [showFlight, setShowFlight] = useState(!rx);
  const [spray, setSpray] = useState<{ field: string; report: SprayReport } | null>(null);
  const [dataDemo, setDataDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Layers whose answer did not come or made no sense. Their count is unknown, which is not the same as none.
  const [failed, setFailed] = useState<ReadonlySet<LayerId>>(new Set());
  const [loading, setLoading] = useState(true);

  // The satellite layer needs a field with a boundary: the one asked for, else the first.
  const fieldId = chosenField || fields[0]?.field_id || "";

  const loadBase = useCallback(async () => {
    setLoading(true);
    viewAsked.current += 1; // an answer still on its way is about the old data
    const [farm, det, fl, presc] = await Promise.all([
      opsGet<Features>("map/geojson"),
      opsGet<Features>("map/detections"),
      opsGet<{ fields: FieldProfile[]; simulation?: boolean }>("fields"),
      rx ? opsGet<WithGeo>(`prescriptions/${encodeURIComponent(rx)}`) : Promise.resolve(null),
    ]);
    setError(farm.ok ? null : farm.error);
    setDataDemo(farm.ok && isDemo(farm.data));
    setFields(fl.ok ? (fl.data.fields ?? []).filter((f) => f.boundary) : []);
    setCloseUp(null);
    setSources((prev) => ({
      ...prev,
      farm: farm.ok ? asCollection(farm.data) : null,
      detections: det.ok ? asCollection(det.data) : null,
      prescription: presc?.ok ? (presc.data.geojson ?? null) : null,
    }));
    setFailed((prev) => {
      const next = new Set(prev);
      for (const [id, answer] of [["farm", farm], ["detections", det], ["prescription", presc]] as const) {
        if (answer && !answer.ok) next.add(id);
        else next.delete(id);
      }
      if (!fl.ok) next.add("satellite"); // without the fields there is nothing to ask the satellite about
      return next;
    });
    setLoading(false);
    refreshStatus();
  }, [rx, refreshStatus]);

  const loadSatellite = useCallback(async () => {
    if (!fieldId) {
      setSources((prev) => ({ ...prev, satellite: null }));
      return;
    }
    const sat = await opsGet<WithGeo>(`satellite?field=${encodeURIComponent(fieldId)}`);
    setSources((prev) => ({ ...prev, satellite: sat.ok ? (sat.data.geojson ?? null) : null }));
    setFailed((prev) => {
      const next = new Set(prev);
      if (sat.ok) next.delete("satellite");
      else next.add("satellite");
      return next;
    });
  }, [fieldId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when the field changes
    void loadSatellite();
  }, [loadSatellite]);

  // Demo only: the design's synthetic replay. Detections appear over synthetic time; a simulated aircraft
  // flies the planned passes over the chosen field. With a live Ops API none of this is shown.
  const replayOn = shellDemo || dataDemo;
  const t0 = replayOn ? clock.t : SCENARIO_TOTAL;
  // An answer belongs to the field it was asked about.
  const report = spray?.field === fieldId ? spray.report : null;
  const crowded = !replayOn && isGrouped(sources.detections?.features);
  const loadView = useCallback(async (box: string) => {
    const asked = ++viewAsked.current;
    await new Promise((done) => setTimeout(done, 250)); // one request when the reader stops, not one per nudge
    if (asked !== viewAsked.current) return;
    const det = await opsGet<Features>(`map/detections?bbox=${box}`);
    // The proxy can answer with sample data when the station drops out. That must not replace real weeds.
    if (asked === viewAsked.current && det.ok && !isDemo(det.data)) setCloseUp(asCollection(det.data));
  }, []);
  const shownSources = useMemo<LayerSources>(() => {
    if (!replayOn) return { ...sources, detections: closeUp ?? sources.detections, spray: report };
    const det = stripTimestamps(sources.detections);
    const n = det?.features.length ?? 0;
    return {
      ...sources,
      spray: report,
      farm: stripTimestamps(sources.farm),
      satellite: stripTimestamps(sources.satellite),
      prescription: stripTimestamps(sources.prescription),
      detections: det
        ? { ...det, features: det.features.filter((_, i) => detectionShowAt(i, n) <= t0) }
        : det,
    };
  }, [sources, closeUp, report, replayOn, t0]);

  const places = visible.has("spray") && report?.features.length ? report.features : null;
  const merged = useMemo(() => {
    // Beside the spray check's marks, a soil probe's dot would read as one more weed.
    const farm = places && shownSources.farm
      ? { ...shownSources.farm, features: shownSources.farm.features.filter((f) => f.geometry?.type !== "Point") }
      : shownSources.farm;
    return mergeLayers({ ...shownSources, farm }, visible);
  }, [shownSources, visible, places]);
  const hasAny = merged.features.length > 0;
  // Fit the map to the whole farm. Fitting it to a close-up would pull the reader's view about.
  const whole = useMemo(() => (crowded ? mergeLayers(sources, visible).features : null), [crowded, sources, visible]);
  /** Every detection counts, also those that share a dot. */
  const countOf = (id: LayerId) => failed.has(id) ? "?" : (crowded && sources[id]?.total) || (shownSources[id]?.features?.length ?? 0);

  const flight = useMemo(() => {
    const ring = (fields.find((f) => f.field_id === fieldId) ?? fields[0])?.boundary?.coordinates?.[0];
    if (!replayOn || !showFlight || !ring) return null;
    return surveyAt(ring.slice(0, -1).map(([lng, lat]) => [lat, lng]), t0); // the last point repeats the first
  }, [replayOn, showFlight, fields, fieldId, t0]);

  /** Show the answer on its own: the field, and the places in it. */
  function showSpray(next: SprayReport | null) {
    setSpray(next && { field: fieldId, report: next });
    if (!next?.features.length) return;
    setVisible(new Set<LayerId>(["farm", "spray"]));
    setShowFlight(false);
  }

  function toggle(id: LayerId) {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const label = (id: LayerId) => (id === "detections" && replayOn ? t("d.kc6493b46") : t(LAYER_LABEL[id]));
  const swatch = (id: LayerId) =>
    colourFor({ source_layer: id, layer: id === "farm" ? "field" : id, kind: id === "satellite" ? "ndvi_decline" : undefined, rate: 1 });

  const scrubbing = replayOn && (showFlight || visible.has("detections"));

  return (
    <>
      <OpsPageHead title={t("nav.map")} sub={t(scrubbing ? "d.k244a57c1" : places ? "spray.how" : "map.sub")}>
        <RefreshButton onClick={() => {
            void loadBase();
            void loadSatellite();
          }} />
      </OpsPageHead>

      {loading ? <p className="muted cap" style={{ marginBottom: 12 }}>{t("common.loading")}</p> : null}
      {(offline || error) && !hasAny ? (
        <div style={{ marginBottom: 16 }}>
          <OpsEmptyState title={t("map.title")} detail={error ? t("common.error", { error: say(error) }) : t("shell.unreachable")} />
        </div>
      ) : null}

      {scrubbing ? (
        <OpsScrubber t={clock.t} playing={clock.playing} onToggle={clock.toggle} onSeek={clock.seek} />
      ) : null}

      <div className="maplayout">
        <div>
          <div className="mapwrap">
            <div className="leaflet-wrap">
              <OpsMapLazy
                geojson={merged}
                focus={places ?? whole}
                onView={crowded ? loadView : undefined}
                className="h-full w-full"
                flightLine={flight?.path}
                flightProgress={flight?.upTo}
                aircraft={flight?.point}
              />
            </div>
            {replayOn ? <div className="mapnote">{t("map.noteDemo")}</div> : null}
          </div>
          {visible.has("detections") && isGrouped(shownSources.detections?.features) ? (
            <p className="mapsay">
              {t("map.grouped")} {t("map.zoomIn")}
            </p>
          ) : null}
          {failed.size && !(offline && !hasAny) ? (
            <p className="mapsay" role="alert">
              {t("map.failed", { layers: LAYER_IDS.filter((id) => failed.has(id)).map(label).join(", ") })}
            </p>
          ) : null}
          <div className="legend">
            {places ? SPRAY_ORDER.filter((s) => report?.counts[s]).map((s) => (
              <span key={s}>
                <SprayMark status={s} />
                <span>{say(SPRAY_LOOK[s].name)}</span>
              </span>
            )) : null}
            {LAYER_IDS.filter((id) => id !== "spray" && visible.has(id)).map((id) => (
              <span key={id}>
                <span className="sw" aria-hidden="true" style={{ background: swatch(id) }} />
                <span>{label(id)}</span>
              </span>
            ))}
            {replayOn && showFlight ? (
              <>
                <span>
                  <i style={{ borderColor: "#F5C400", borderTopWidth: 4 }} aria-hidden="true" />
                  <span>{t("d.k0fc842f8")}</span>
                </span>
                <span>
                  <svg width="14" height="14" aria-hidden="true">
                    <circle cx="7" cy="7" r="5" fill="#006EB0" />
                  </svg>
                  <span>{t("d.k4dacb97d")}</span>
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="stack">
          <SprayCheck field={fieldId} demo={replayOn} asked={params.has("spray")} report={report} onReport={showSpray} />

          <div className="lp">
            <h2>{t("d.k32806db2")}</h2>
            {LAYER_IDS.filter((id) => id !== "spray" || report).map((id) => {
              return (
                <label key={id}>
                  <input type="checkbox" checked={visible.has(id)} onChange={() => toggle(id)} />
                  <span>
                    {label(id)} ({countOf(id)})
                  </span>
                </label>
              );
            })}
            {replayOn ? (
              <label>
                <input type="checkbox" checked={showFlight} onChange={() => setShowFlight((v) => !v)} />
                <span>{t("d.k0fc842f8")}</span>
              </label>
            ) : null}
            {fields.length ? (
              <>
                <span className="fl">{t("map.selectField")}</span>
                <select
                  aria-label={t("map.selectField")}
                  value={fieldId}
                  onChange={(e) => setChosenField(e.target.value)}
                >
                  {fields.map((f) => (
                    <option key={f.field_id} value={f.field_id}>
                      {say(f.name || f.field_id)}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
          </div>

          <div className="panel">
            <header>
              <h2>{t("d.kf7af5cf1")}</h2>
              {replayOn ? <DemoTag label={t("d.kabe8a16e")} /> : null}
            </header>
            <div className="pb">
              <div className="kv">
                <div>{t("d.k07208aa3")}</div>
                <div className="mono">{visible.has("detections") ? countOf("detections") : 0}</div>
                <div>{t("d.k806ef808")}</div>
                <div>{replayOn ? t("d.k4445a7cd") : t("map.srcLive")}</div>
                {replayOn ? (
                  <>
                    <div>{t("d.k2578b0c4")}</div>
                    <div>{t("d.kdadc3988")}</div>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* The same features as text: for keyboard and screen-reader users, and small screens. */}
      <details className="panel" style={{ marginTop: 16 }}>
        <summary style={{ cursor: "pointer", padding: "12px 16px", font: "600 14px/20px var(--ae-font)", color: "var(--ae-navy)" }}>
          {t("map.list")} ({merged.features.length})
        </summary>
        <ul style={{ maxHeight: 320, overflowY: "auto", padding: "0 16px 12px", fontSize: 14 }}>
          {merged.features.length === 0 ? <li className="muted">{t("common.none")}</li> : null}
          {merged.features.slice(0, 500).map((f) => {
            const layer = (f.properties?.source_layer as LayerId | undefined) ?? "farm";
            return (
              <li key={String(f.id)} style={{ borderBottom: "1px solid var(--ae-border)", padding: "4px 0" }}>
                <span className="muted">{label(layer)}:</span> {describe(f, say)}
                {replayOn ? (
                  <>
                    {" "}
                    <DemoTag label={t("d.kabe8a16e")} />
                  </>
                ) : null}
              </li>
            );
          })}
          {merged.features.length > 500 ? (
            <li className="muted" style={{ padding: "4px 0" }}>{t("map.listMore", { n: merged.features.length - 500 })}</li>
          ) : null}
        </ul>
      </details>
    </>
  );
}

export default function OpsMapPage() {
  return (
    <Suspense fallback={null}>
      <OpsMapInner />
    </Suspense>
  );
}
