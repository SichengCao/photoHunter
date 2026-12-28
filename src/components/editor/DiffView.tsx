"use client";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n/dict";
import { diffSpecs, type Change } from "@/modules/task/diff";
import type { Shot, TaskSpec } from "@/modules/task/spec";
import { fieldLabel, fieldValue, moveSummary, type T } from "./format";

/** Readable before/after comparison of two specs: whole-video fields first, then each shot. */
export function DiffView({ before, after }: { before: TaskSpec; after: TaskSpec }) {
  const { t } = useI18n();
  const changes = diffSpecs(before, after);
  if (changes.length === 0) return <p className="faint">{t("diff.none")}</p>;

  const plan = changes.filter((c) => c.kind === "field");
  const shotIds = [...new Set(changes.flatMap((c) => ("shotId" in c ? [c.shotId] : [])))];
  const order = (id: string) => {
    const i = after.shots.findIndex((s) => s.id === id);
    return i >= 0 ? i : 1000 + before.shots.findIndex((s) => s.id === id);
  };

  return (
    <div className="diff" data-testid="diff">
      {plan.length > 0 && (
        <section>
          <h4>{t("diff.plan")}</h4>
          {plan.map((c) => (
            <Row
              key={c.path}
              label={fieldLabel(t, c.path)}
              before={fieldValue(t, c.path, c.before)}
              after={fieldValue(t, c.path, c.after)}
            />
          ))}
        </section>
      )}
      {shotIds
        .toSorted((a, b) => order(a) - order(b))
        .map((id) => (
          <ShotChanges
            key={id}
            id={id}
            changes={changes.filter((c) => "shotId" in c && c.shotId === id)}
            before={before}
            after={after}
            t={t}
          />
        ))}
    </div>
  );
}

function ShotChanges({
  id,
  changes,
  before,
  after,
  t,
}: {
  id: string;
  changes: Change[];
  before: TaskSpec;
  after: TaskSpec;
  t: T;
}) {
  const b = before.shots.find((s) => s.id === id);
  const a = after.shots.find((s) => s.id === id);
  const shot = (a ?? b)!;
  const n = a ? after.shots.indexOf(a) + 1 : before.shots.indexOf(b!) + 1;
  const added = changes.some((c) => c.kind === "shotAdded");
  const removed = changes.some((c) => c.kind === "shotRemoved");
  const moved = changes.find((c) => c.kind === "shotMoved");
  return (
    <section data-shot={id}>
      <h4>
        {n} · {shot.name} {added && <span className="badge ok">{t("diff.added")}</span>}
        {removed && <span className="badge bad">{t("diff.removed")}</span>}
      </h4>
      {moved && moved.kind === "shotMoved" && (
        <p className="faint">{t("diff.moved", { from: moved.from + 1, to: moved.to + 1 })}</p>
      )}
      {added && a && (
        <p className="faint">
          {moveSummary(t, a.movement)} · {a.durationSec} s
        </p>
      )}
      {changes.map((c) =>
        c.kind === "shotField" ? (
          <ShotField key={c.path} path={c.path} before={c.before} after={c.after} t={t} />
        ) : null,
      )}
    </section>
  );
}

function ShotField({ path, before, after, t }: { path: string; before: unknown; after: unknown; t: T }) {
  const label = t(`sf.${path}` as MessageKey);
  switch (path) {
    case "movement":
      return (
        <Row
          label={label}
          before={moveSummary(t, before as Shot["movement"])}
          after={moveSummary(t, after as Shot["movement"])}
        />
      );
    case "durationSec":
      return <Row label={label} before={`${before} s`} after={`${after} s`} />;
    case "lens":
      return <Row label={label} before={t(`lens.${before as "main"}`)} after={t(`lens.${after as "main"}`)} />;
    case "continuesPrevious":
      return (
        <Row
          label={label}
          before={t(before ? "common.yes" : "common.no")}
          after={t(after ? "common.yes" : "common.no")}
        />
      );
    case "stage": {
      const s = (v: unknown) => (v === null ? t("sb.stageNone") : `#${Number(v) + 1}`);
      return <Row label={label} before={s(before)} after={s(after)} />;
    }
    case "camera":
      return (
        <Row
          label={label}
          before={(before as Shot["camera"]).placementNote}
          after={(after as Shot["camera"]).placementNote}
        />
      );
    case "acceptance": {
      const fmt = (x: Shot["acceptance"][number]) => `[${t(`acc.${x.category}`)}] ${x.text}`;
      return (
        <ListDiff
          label={label}
          before={(before as Shot["acceptance"]).map(fmt)}
          after={(after as Shot["acceptance"]).map(fmt)}
        />
      );
    }
    case "instructions":
    case "subjects":
      return <ListDiff label={label} before={before as string[]} after={after as string[]} />;
    default:
      return <Row label={label} before={String(before)} after={String(after)} />;
  }
}

function Row({ label, before, after }: { label: string; before: ReactNode; after: ReactNode }) {
  return (
    <div className="diff-row">
      <span className="faint">{label}</span>
      <del>{before}</del>
      <span aria-hidden>→</span>
      <ins>{after}</ins>
    </div>
  );
}

function ListDiff({ label, before, after }: { label: string; before: string[]; after: string[] }) {
  const gone = before.filter((x) => !after.includes(x));
  const added = after.filter((x) => !before.includes(x));
  return (
    <div className="diff-list">
      <span className="faint">{label}</span>
      <ul className="list-plain">
        {gone.map((x) => (
          <li key={`-${x}`}>
            <del>− {x}</del>
          </li>
        ))}
        {added.map((x) => (
          <li key={`+${x}`}>
            <ins>+ {x}</ins>
          </li>
        ))}
        {gone.length === 0 && added.length === 0 && <li className="faint">↕</li>}
      </ul>
    </div>
  );
}
