"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { mergeLayers } from "@/lib/map-layers";
import { opsGet } from "@/lib/ops-api";
import { SEVERITY_LABEL, severityClass } from "@/lib/ops-severity";
import type {
  AlertRow,
  AlertsResponse,
  FeatureCollection,
  MapGeoResponse,
  OverviewResponse,
  Recommendation,
  RecommendationsResponse,
} from "@/lib/ops-types";
import { OpsEmptyState } from "@/components/ops/OpsEmptyState";
import { OpsMapLazy } from "@/components/ops/OpsMapLazy";
import { RefreshButton } from "@/components/ops/OpsPageHead";
import { useOpsStatus } from "@/components/ops/OpsShell";

const SHOWN = 3;
const REC_LABEL = { 1: "rec.p1", 2: "rec.p2", 3: "rec.p3" } as const;

export default function OpsOverviewPage() {
  const { t, say } = useI18n();
  const { offline, demo, refreshStatus } = useOpsStatus();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // null = not loaded (or failed): shown as such, never as "nothing to do".
  const [recs, setRecs] = useState<Recommendation[] | null>(null);
  const [alerts, setAlerts] = useState<AlertRow[] | null>(null);
  const [farm, setFarm] = useState<FeatureCollection | null>(null);
  const [finds, setFinds] = useState<FeatureCollection | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [result, rec, al, geo, det] = await Promise.all([
      opsGet<OverviewResponse>("overview"),
      opsGet<RecommendationsResponse>("recommendations"),
      opsGet<AlertsResponse>("alerts"),
      opsGet<MapGeoResponse>("map/geojson"),
      opsGet<MapGeoResponse>("map/detections"),
    ]);
    setRecs(rec.ok ? (rec.data.recommendations ?? []) : null);
    setAlerts(al.ok ? (al.data.alerts ?? []) : null);
    setFarm(geo.ok ? geo.data : null);
    setFinds(det.ok ? det.data : null);
    if (!result.ok) {
      setError(result.error);
      setData(result.data ?? null);
    } else {
      setError(null);
      setData(result.data);
    }
    setLoading(false);
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const map = useMemo(
    () => mergeLayers({ farm, detections: finds }, new Set(["farm", "detections"])),
    [farm, finds],
  );
  const shown = finds?.features.length ?? 0;
  const total = finds?.total ?? 0;
  const todo = recs ? [...recs].sort((a, b) => a.priority - b.priority).slice(0, SHOWN) : null;
  const open = alerts?.filter((a) => a.state !== "RESOLVED").slice(0, SHOWN) ?? null;

  const cards = [
    { label: t("ov.devices"), value: data?.device_count },
    { label: t("ov.weatherObs"), value: data?.weather_count },
    { label: t("ov.soil"), value: data?.soil_count },
    { label: t("ov.openAlerts"), value: data?.open_alerts },
    { label: t("ov.layersOn"), value: data?.map_layers_enabled },
    { label: t("ov.tasks"), value: data?.tasks_open },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{t("ov.eyebrow")}</p>
          <h1 className="section-title mt-1 text-xl sm:text-2xl">
            {t("ov.title")}
          </h1>
        </div>
        <RefreshButton onClick={() => void load()} />
      </div>

      {loading ? (
        <p className="text-sm text-muted">{t("ov.loading")}</p>
      ) : offline || error ? (
        <OpsEmptyState
          title={t("ov.unreachable")}
          detail={error ? t("ov.blank", { error }) : undefined}
        />
      ) : null}

      <div className="ovgrid">
        <section className="panel" aria-labelledby="ov-map">
          <header>
            <h2 id="ov-map">{t("ov.map")}</h2>
            <Link href="/ops/map">{t("ov.mapAll")}</Link>
          </header>
          {farm || loading ? (
            <div className="mapwrap">
              <div className="leaflet-wrap">
                <OpsMapLazy geojson={map} className="h-full w-full" />
              </div>
            </div>
          ) : (
            <p className="pb muted">{t("ov.partFailed")}</p>
          )}
          {total > shown ? (
            <p className="pb muted">
              {t("map.detections")} ({t("map.newestOf", { shown, total })})
            </p>
          ) : null}
        </section>

        <div className="ovside">
          <section className="panel" aria-labelledby="ov-todo">
            <header>
              <h2 id="ov-todo">{t("ov.todo")}</h2>
              <Link href="/ops/recommendations">{t("ov.todoAll")}</Link>
            </header>
            {todo?.length ? (
              <ul className="ovlist">
                {todo.map((r, i) => (
                  <li key={`${r.field_id}-${r.kind}-${i}`}>
                    <strong>{say(r.title)}</strong>
                    <span>{say(r.action)}</span>
                    <span className="muted">
                      {t(REC_LABEL[r.priority])} · {say(r.field_id)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pb muted">{t(loading ? "common.loading" : todo ? "ov.todoNone" : "ov.partFailed")}</p>
            )}
          </section>

          <section className="panel" aria-labelledby="ov-alerts">
            <header>
              <h2 id="ov-alerts">{t("ov.alerts")}</h2>
              <Link href="/ops/alerts">{t("ov.alertsAll")}</Link>
            </header>
            {open?.length ? (
              <ul className="ovlist">
                {open.map((a) => {
                  const sev = severityClass(a.severity);
                  return (
                    <li key={a.alert_id}>
                      <strong>{say(a.title ?? a.message ?? a.alert_id)}</strong>
                      {sev === "neutral" ? null : <span className="muted">{t(SEVERITY_LABEL[sev])}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="pb muted">{t(loading ? "common.loading" : open ? "ov.alertsNone" : "ov.partFailed")}</p>
            )}
          </section>
        </div>
      </div>

      <div className="kpis k6">
        {cards.map((c) => (
          <div key={c.label} className="kpi">
            <div className="l">{c.label}</div>
            <div className={`v${typeof c.value === "number" ? "" : " dash"}`}>
              {typeof c.value === "number" ? c.value : "—"}
            </div>
            {demo && typeof c.value === "number" ? (
              <div className="s">
                <span className="tag-demo">{t("common.demo")}</span>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {data?.ts && !demo ? (
        <p className="text-xs text-muted">
          {t("ov.last")} · <time dateTime={data.ts}>{data.ts}</time>
        </p>
      ) : null}

      <div className="notice">{t("ov.notice")}</div>
    </div>
  );
}
