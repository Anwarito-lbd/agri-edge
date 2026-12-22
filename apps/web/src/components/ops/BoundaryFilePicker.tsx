"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";

import { useI18n } from "@/components/I18nProvider";
import { OpsMapLazy } from "@/components/ops/OpsMapLazy";
import {
  ACCEPTED_FILES,
  boundaryErrorKey,
  formatArea,
  readBoundaryFile,
  type BoundaryFailure,
  type BoundaryFileResult,
  type BoundaryOutline,
} from "@/lib/boundary-file";
import type { FeatureCollection } from "@/lib/ops-types";

type State =
  | { step: "empty" }
  | { step: "reading"; file: string }
  | { step: "failed"; file: string; failure: BoundaryFailure }
  | { step: "read"; result: BoundaryFileResult; index: number };

/**
 * Pick a file, see the outlines in it on a map, choose one. Nothing is saved
 * here: `onChange` hands the chosen outline to the form (null when removed).
 */
export function BoundaryFilePicker({ onChange }: { onChange: (outline: BoundaryOutline | null) => void }) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<State>({ step: "empty" });
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const request = ++latest.current;
    onChange(null);
    setState({ step: "reading", file: file.name });
    const res = await readBoundaryFile(file);
    if (request !== latest.current) return; // another file was picked meanwhile
    if (!res.ok) {
      setState({ step: "failed", file: file.name, failure: res });
      return;
    }
    setState({ step: "read", result: res.data, index: 0 });
    onChange(res.data.boundaries[0]);
  }

  function choose(index: number) {
    if (state.step !== "read") return;
    setState({ ...state, index });
    onChange(state.result.boundaries[index]);
  }

  function remove() {
    latest.current++;
    if (input.current) {
      input.current.value = "";
      input.current.focus();
    }
    setState({ step: "empty" });
    onChange(null);
  }

  const outline = state.step === "read" ? state.result.boundaries[state.index] : null;
  const geojson = useMemo<FeatureCollection | null>(
    () =>
      outline && {
        type: "FeatureCollection",
        features: [
          { type: "Feature", geometry: outline.boundary, properties: { layer: "field", name: outline.name ?? "" } },
        ],
      },
    [outline],
  );
  const label = (o: BoundaryOutline, i: number) => o.name ?? t("fields.outlineN", { n: i + 1 });

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="boundary-file" className="text-sm">{t("fields.file")}</label>
        <input
          ref={input}
          id="boundary-file"
          type="file"
          accept={ACCEPTED_FILES}
          onChange={(e) => void pick(e)}
          aria-describedby="boundary-file-help"
          className="mt-1 block min-h-11 w-full rounded border border-border text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:border-0 file:border-r file:border-border file:bg-transparent file:px-4 file:font-medium file:text-primary"
        />
        <p id="boundary-file-help" className="mt-1 text-sm text-muted">{t("fields.fileHelp")}</p>
      </div>

      <div role="status" className="text-sm">
        {state.step === "reading" ? <p>{t("fields.reading", { file: state.file })}</p> : null}
        {state.step === "read" && outline ? (
          <p className="font-medium text-primary">
            {t("fields.area", { name: label(outline, state.index), ...formatArea(outline.area_ha, lang) })}
          </p>
        ) : null}
      </div>
      {state.step === "failed" ? (
        <p role="alert" className="notice-safety break-words">
          <strong>{state.file}</strong>
          {" — "}
          {state.failure.key
            ? t(state.failure.key)
            : t(state.failure.forbidden ? "common.forbidden" : "common.error", { error: state.failure.error })}
        </p>
      ) : null}

      {state.step === "read" && outline ? (
        <>
          {state.result.boundaries.length > 1 ? (
            <label className="block text-sm">
              {t("fields.chooseOutline", { n: state.result.boundaries.length })}
              <select
                value={state.index}
                onChange={(e) => choose(Number(e.target.value))}
                className="mt-1 min-h-11 w-full rounded border border-border px-2"
              >
                {state.result.boundaries.map((b, i) => (
                  <option key={i} value={i}>{`${label(b, i)} — ${formatArea(b.area_ha, lang).ha} ha`}</option>
                ))}
              </select>
            </label>
          ) : null}
          {state.result.warnings.includes("no_prj") ? <p className="notice">{t("fields.noPrj")}</p> : null}
          <div
            role="group"
            aria-label={t("fields.mapLabel")}
            className="isolate h-[22rem] overflow-hidden rounded border border-border"
          >
            <OpsMapLazy geojson={geojson} />
          </div>
          <p className="text-sm text-muted">
            {state.result.crs ? `${t("fields.converted", { crs: state.result.crs })} ` : ""}
            {t("fields.checkMap")}
          </p>
          {state.result.skipped.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer py-3">{t("fields.skipped", { n: state.result.skipped.length })}</summary>
              <ul className="list-disc space-y-1 pl-5">
                {state.result.skipped.map((s, i) => {
                  const key = boundaryErrorKey(s.code);
                  return <li key={i}>{`${s.name ?? "—"}: ${key ? t(key) : s.code}`}</li>;
                })}
              </ul>
            </details>
          ) : null}
          <button type="button" className="btn-secondary" onClick={remove}>{t("fields.removeOutline")}</button>
        </>
      ) : null}
    </div>
  );
}
