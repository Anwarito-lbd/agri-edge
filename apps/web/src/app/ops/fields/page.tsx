"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { useI18n } from "@/components/I18nProvider";
import { BoundaryFilePicker } from "@/components/ops/BoundaryFilePicker";
import { useOpsStatus } from "@/components/ops/OpsShell";
import { boundaryErrorKey, type BoundaryOutline } from "@/lib/boundary-file";
import { opsGet, opsPost } from "@/lib/ops-api";
import type { FieldProfile } from "@/lib/ops-types";
import { fromHash } from "@/lib/planner";

const CROPS = ["canola", "spring_wheat", "potato"];
const SOILS = ["sand", "loamy_sand", "sandy_loam", "loam", "silt_loam", "silt", "silty_clay_loam", "silty_clay", "clay"];

export default function FieldsPage() {
  const { t, say } = useI18n();
  const { refreshStatus } = useOpsStatus();
  const [fields, setFields] = useState<FieldProfile[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  // Shown beside the save button: with a map in the form, the top of the page is off screen.
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const saveStatus = useRef<HTMLDivElement>(null);
  const [outline, setOutline] = useState<BoundaryOutline | null>(null);
  const [position, setPosition] = useState({ lat: "", lon: "" });
  // A list that failed to load must not read as "no fields".
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const res = await opsGet<{ fields?: FieldProfile[]; simulation?: boolean }>("fields");
    setFields(res.ok ? (res.data.fields ?? []) : []);
    setError(res.ok ? null : res.error);
    setLoading(false);
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void load();
  }, [load]);

  useEffect(() => {
    if (saveMsg) saveStatus.current?.scrollIntoView({ block: "nearest" });
  }, [saveMsg]);

  function pickOutline(o: BoundaryOutline | null) {
    const filled = outline && position.lat === String(outline.lat) && position.lon === String(outline.lon);
    setOutline(o);
    if (o) setPosition({ lat: String(o.lat), lon: String(o.lon) });
    // The centre of an outline that is gone must not be saved as this field's position.
    else if (filled) setPosition({ lat: "", lon: "" });
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaveMsg(null);
    const f = new FormData(e.currentTarget);
    let boundary: FieldProfile["boundary"] = outline?.boundary ?? null;
    const raw = String(f.get("boundary") || "").trim();
    if (!boundary && raw) {
      try {
        const plan = fromHash(raw.slice(raw.indexOf("#") + 1));
        const parsed = plan
          ? { type: "Polygon", coordinates: [[...plan.ring, plan.ring[0]].map(([lat, lng]) => [lng, lat])] }
          : JSON.parse(raw);
        boundary = parsed.type === "Feature" ? parsed.geometry : parsed;
      } catch {
        setSaveMsg({ ok: false, text: t("fields.badBoundary") });
        return;
      }
    }
    const body: FieldProfile = {
      field_id: String(f.get("field_id")),
      name: String(f.get("name")),
      crop: String(f.get("crop")),
      seeded: String(f.get("seeded")),
      soil: String(f.get("soil")),
      lat: Number(f.get("lat")),
      lon: Number(f.get("lon")),
      irrigated: f.get("irrigated") === "on",
      ...(boundary ? { boundary } : {}),
    };
    const res = await opsPost<{ field?: FieldProfile; simulation?: boolean; code?: string; error?: string }>("fields", body);
    if (res.ok) {
      await load(); // first: the new table row moves the form down
      setSaveMsg({ ok: true, text: t("fields.saved", { id: body.field_id }) });
    } else {
      const key = boundaryErrorKey(res.data?.code ?? res.data?.error);
      setSaveMsg({
        ok: false,
        text: key ? t(key) : t(res.forbidden ? "common.forbidden" : "common.error", { error: res.error }),
      });
    }
  }

  async function refreshSatellite(id: string) {
    const res = await opsPost("satellite/refresh", { field_id: id });
    setMsg(res.ok ? t("fields.refreshStarted", { id }) : t("common.error", { error: res.error }));
  }

  const input = "mt-1 w-full rounded border border-border px-2 py-1.5";
  return (
    <div className="space-y-5">
      <div>
        <h1 className="section-title text-xl sm:text-2xl">{t("fields.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("fields.intro")}</p>
      </div>
      {msg ? <p role="status" className="text-sm font-medium text-primary">{msg}</p> : null}
      <section className="card overflow-x-auto border border-border bg-white">
        <table className="table-inst w-full">
          <thead>
            <tr>
              <th>{t("fields.name")}</th><th>{t("fields.crop")}</th>
              <th>{t("fields.seeded")}</th><th>{t("fields.soil")}</th><th>{t("fields.irrigated")}</th>
              <th>{t("fields.satellite")}</th>
            </tr>
          </thead>
          <tbody>
            {fields.length === 0 ? (
              <tr><td colSpan={6}>{error ? t("common.error", { error: say(error) }) : t(loading ? "common.loading" : "fields.empty")}</td></tr>
            ) : fields.map((f) => (
              <tr key={f.field_id}>
                <td className="emph">{say(f.name)}</td><td>{say(f.crop)}</td>
                <td>{f.seeded}</td><td>{say(f.soil)}</td><td>{f.irrigated ? "✓" : "—"}</td>
                <td>
                  {f.boundary ? (
                    <button type="button" className="btn-secondary text-xs" onClick={() => void refreshSatellite(f.field_id)}>
                      {t("fields.refresh")}
                    </button>
                  ) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <form onSubmit={(e) => void save(e)} className="card grid gap-3 border border-border bg-white p-4 sm:grid-cols-2">
        <h3 className="font-semibold sm:col-span-2">{t("fields.add")}</h3>
        <label className="text-sm">{t("fields.id")}<input name="field_id" required pattern="[^\/]{1,64}" className={input} /></label>
        <label className="text-sm">{t("fields.name")}<input name="name" required className={input} /></label>
        <label className="text-sm">{t("fields.crop")}
          <select name="crop" className={input}>{CROPS.map((c) => <option key={c} value={c}>{say(c)}</option>)}</select>
        </label>
        <label className="text-sm">{t("fields.soil")}
          <select name="soil" className={input}>{SOILS.map((c) => <option key={c} value={c}>{say(c)}</option>)}</select>
        </label>
        <label className="text-sm">{t("fields.seeded")}<input name="seeded" type="date" required className={input} /></label>
        <label className="flex items-center gap-2 text-sm"><input name="irrigated" type="checkbox" /> {t("fields.irrigated")}</label>
        <label className="text-sm">{t("fields.lat")}
          <input name="lat" type="number" step="any" required className={input}
            value={position.lat} onChange={(e) => setPosition({ ...position, lat: e.target.value })} />
        </label>
        <label className="text-sm">{t("fields.lon")}
          <input name="lon" type="number" step="any" required className={input}
            value={position.lon} onChange={(e) => setPosition({ ...position, lon: e.target.value })} />
        </label>
        <fieldset className="min-w-0 space-y-3 sm:col-span-2">
          <legend className="font-semibold">{t("fields.boundaryTitle")}</legend>
          <p className="text-sm text-muted">{t("fields.boundaryWhy")}</p>
          <Link href="/plan" className="text-sm font-medium text-primary underline">{t("fields.openPlanner")}</Link>
          <BoundaryFilePicker onChange={pickOutline} />
          {outline ? null : (
            <details className="text-sm">
              <summary className="cursor-pointer py-3">{t("fields.paste")}</summary>
              <label>{t("fields.boundary")}
                <textarea name="boundary" rows={3} className={`${input} font-mono text-xs`} />
              </label>
            </details>
          )}
        </fieldset>
        <div ref={saveStatus} role="status" className="scroll-my-20 text-sm sm:col-span-2">
          {saveMsg ? (
            <p className={saveMsg.ok ? "font-medium text-primary" : "notice-safety break-words"}>{saveMsg.text}</p>
          ) : null}
        </div>
        <button type="submit" className="btn-primary sm:col-span-2">{t("common.save")}</button>
      </form>
    </div>
  );
}
