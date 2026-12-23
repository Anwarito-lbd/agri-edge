"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import type {
  AdvisoryMsg,
  AlertMsg,
  BatteryMsg,
  DetectionFeature,
  DetectionsGeoJson,
  DockMsg,
  GpsMsg,
  HeartbeatMsg,
  QaFlagsMsg,
  StatusSnapshot,
} from "@/lib/mock-pi/types";

type LiveState = {
  heartbeat: HeartbeatMsg | null;
  gps: GpsMsg | null;
  battery: BatteryMsg | null;
  qa_flags: QaFlagsMsg | null;
  advisory: AdvisoryMsg | null;
  dock: DockMsg | null;
  alerts: AlertMsg[];
  detections: DetectionFeature[];
  streamConnected: boolean;
  lastEventAt: string | null;
  error: string | null;
};

const INITIAL: LiveState = {
  heartbeat: null,
  gps: null,
  battery: null,
  qa_flags: null,
  advisory: null,
  dock: null,
  alerts: [],
  detections: [],
  streamConnected: false,
  lastEventAt: null,
  error: null,
};

function mergeSnapshot(snap: StatusSnapshot, detections: DetectionFeature[]): LiveState {
  return {
    heartbeat: snap.heartbeat,
    gps: snap.gps,
    battery: snap.battery,
    qa_flags: snap.qa_flags,
    advisory: snap.advisory,
    dock: snap.dock,
    alerts: snap.alerts,
    detections,
    streamConnected: false,
    lastEventAt: snap.ts,
    error: null,
  };
}

export function CompanionLive() {
  const { t, say, lang } = useI18n();
  const [live, setLive] = useState<LiveState>(INITIAL);
  const esRef = useRef<EventSource | null>(null);
  const detectionsRef = useRef<DetectionFeature[]>([]);

  const applyFrame = useCallback((raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const msg = raw as { topic?: string };
    const ts =
      typeof (raw as { ts?: string }).ts === "string"
        ? (raw as { ts: string }).ts
        : new Date().toISOString();

    setLive((prev) => {
      const next: LiveState = { ...prev, lastEventAt: ts, streamConnected: true, error: null };
      switch (msg.topic) {
        case "heartbeat":
          next.heartbeat = raw as HeartbeatMsg;
          break;
        case "gps":
          next.gps = raw as GpsMsg;
          break;
        case "battery":
          next.battery = raw as BatteryMsg;
          break;
        case "qa_flags":
          next.qa_flags = raw as QaFlagsMsg;
          break;
        case "advisory":
          next.advisory = raw as AdvisoryMsg;
          break;
        case "dock":
          next.dock = raw as DockMsg;
          break;
        case "alert": {
          const alert = raw as AlertMsg;
          const rest = prev.alerts.filter((a) => a.id !== alert.id);
          next.alerts = [alert, ...rest].slice(0, 12);
          break;
        }
        case "detections":
          // count-only frame; full features refreshed separately on snapshot / geojson
          break;
        default:
          break;
      }
      return next;
    });
  }, []);

  const ackAlert = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/v1/alerts/${encodeURIComponent(id)}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "ack_alert" }),
      });
      if (!res.ok) return;
      setLive((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) =>
          a.id === id ? { ...a, acked: true } : a,
        ),
      }));
    } catch {
      /* ignore demo ack errors */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const [statusRes, geoRes] = await Promise.all([
          fetch("/api/v1/status", { cache: "no-store" }),
          fetch("/api/v1/detections.geojson", { cache: "no-store" }),
        ]);
        if (!statusRes.ok) throw new Error(`status ${statusRes.status}`);
        const snap = (await statusRes.json()) as StatusSnapshot;
        let features: DetectionFeature[] = [];
        if (geoRes.ok) {
          const fc = (await geoRes.json()) as DetectionsGeoJson;
          features = fc.features ?? [];
        }
        if (cancelled) return;
        detectionsRef.current = features;
        setLive(mergeSnapshot(snap, features));
      } catch (e) {
        if (!cancelled) {
          setLive((prev) => ({
            ...prev,
            error: e instanceof Error ? e.message : "bootstrap failed",
          }));
        }
      }
    }

    function connectStream() {
      if (cancelled) return;
      esRef.current?.close();
      const es = new EventSource("/api/v1/stream");
      esRef.current = es;

      const onPayload = (ev: MessageEvent) => {
        try {
          const data = JSON.parse(ev.data as string);
          if (data && data.demo === true && data.heartbeat) {
            // snapshot event
            const snap = data as StatusSnapshot;
            setLive((prev) => ({
              ...mergeSnapshot(snap, prev.detections.length ? prev.detections : detectionsRef.current),
              streamConnected: true,
            }));
            // refresh geojson occasionally with snapshot
            void fetch("/api/v1/detections.geojson", { cache: "no-store" })
              .then((r) => (r.ok ? r.json() : null))
              .then((fc: DetectionsGeoJson | null) => {
                if (!fc || cancelled) return;
                detectionsRef.current = fc.features;
                setLive((prev) => ({ ...prev, detections: fc.features }));
              })
              .catch(() => undefined);
            return;
          }
          applyFrame(data);
        } catch {
          /* ignore malformed */
        }
      };

      es.addEventListener("snapshot", onPayload);
      for (const topic of [
        "heartbeat",
        "gps",
        "battery",
        "qa_flags",
        "advisory",
        "dock",
        "alert",
        "detections",
      ]) {
        es.addEventListener(topic, onPayload);
      }
      es.onmessage = onPayload;
      es.onopen = () => {
        setLive((prev) => ({ ...prev, streamConnected: true, error: null }));
      };
      es.onerror = () => {
        setLive((prev) => ({ ...prev, streamConnected: false }));
        // EventSource reconnects automatically
      };
    }

    void bootstrap().then(connectStream);

    // Periodic geojson refresh so detection list jitters with mock
    const geoTimer = setInterval(() => {
      void fetch("/api/v1/detections.geojson", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((fc: DetectionsGeoJson | null) => {
          if (!fc || cancelled) return;
          detectionsRef.current = fc.features;
          setLive((prev) => ({ ...prev, detections: fc.features }));
        })
        .catch(() => undefined);
    }, 8000);

    return () => {
      cancelled = true;
      clearInterval(geoTimer);
      esRef.current?.close();
      esRef.current = null;
    };
  }, [applyFrame]);

  const n = (value: number) => new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 0 }).format(value);
  const { battery, gps, advisory } = live;
  const fix = gps ? (gps.fix_type >= 4 ? "precise" : gps.fix_type === 3 ? "good" : "poor") : null;
  const weather = advisory?.decision === "go" ? "go" : advisory?.decision === "no_go" ? "nogo" : "unknown";

  return (
    <div className="v2">
      <section className="phone-page">
        <div className="wrap">
          <div>
            <h1>{t("pg.phone.title")}</h1>
            <p className="lede">{t("pg.phone.lede")}</p>
            <Link href="/ops" className="btn btn-canola">{t("pg.phone.station")}</Link>
            <p className="note">{t("pg.phone.sample")}</p>
          </div>
          <div className="handset">
            <p className="handset-live">
              <i className={live.streamConnected ? "on" : undefined} aria-hidden="true" />
              {t(live.streamConnected ? "pg.phone.live" : "pg.phone.waiting")}
            </p>
            <div className={`handset-weather ${weather}`}>
              <b>{t(`pg.phone.${weather}`)}</b>
              {advisory?.wind_mps != null && <span>{t("pg.phone.wind", { n: n(advisory.wind_mps * 3.6) })}</span>}
            </div>
            <dl>
              <div>
                <dt>{t("pg.phone.battery")}</dt>
                <dd className={battery && battery.remaining_pct <= 25 ? "low" : undefined}>{battery ? `${n(battery.remaining_pct)}\u00a0%` : "–"}</dd>
              </div>
              <div>
                <dt>{t("pg.phone.height")}</dt>
                <dd>{gps ? `${n(gps.alt_m_agl)}\u00a0m` : "–"}</dd>
              </div>
              <div>
                <dt>{t("pg.phone.gps")}</dt>
                <dd>{fix ? t(`pg.phone.gps.${fix}`) : "–"}</dd>
              </div>
            </dl>
            <h2>{t("pg.phone.alerts")}</h2>
            <ul>
              {live.alerts.length === 0 && <li>{t("pg.phone.alerts.none")}</li>}
              {live.alerts.slice(0, 3).map((a) => (
                <li key={a.id}>
                  <span>{t(`pg.phone.alert.${a.type}`)}</span>
                  {a.acked ? <span className="seen">{t("pg.phone.acked")}</span> : a.ackable && (
                    <button type="button" onClick={() => void ackAlert(a.id)}>{t("pg.phone.ack")}</button>
                  )}
                </li>
              ))}
            </ul>
            <h2>{t("pg.phone.finds")}</h2>
            <ul>
              {live.detections.slice(0, 4).map((f) => (
                <li key={String(f.id)}>
                  <span>{say(f.properties.label)}</span>
                  <span className="seen">{t("pg.phone.sure", { n: n(f.properties.confidence * 100) })}</span>
                </li>
              ))}
            </ul>
            <p className="handset-lock">{t("pg.phone.locked")}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
