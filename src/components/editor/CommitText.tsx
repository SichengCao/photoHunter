"use client";
import { useState } from "react";

interface Props {
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  rows?: number;
  placeholder?: string;
  label?: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
  step?: number;
  testId?: string;
}

/**
 * A text field that edits a local copy and commits on blur or Enter, so typing produces one
 * undo step instead of one per keystroke. Remounted (by key) when the committed value changes,
 * e.g. after undo.
 */
export function CommitText(props: Props) {
  return <Field key={props.value} {...props} />;
}

function Field({
  value,
  onCommit,
  multiline,
  rows = 3,
  placeholder,
  label,
  type = "text",
  min,
  max,
  step,
  testId,
}: Props) {
  const [v, setV] = useState(value);
  const commit = () => {
    if (v !== value) onCommit(v);
  };
  const common = {
    className: "input",
    value: v,
    placeholder,
    "aria-label": label,
    "data-testid": testId,
    onChange: (e: { target: { value: string } }) => setV(e.target.value),
    onBlur: commit,
  };
  return multiline ? (
    <textarea {...common} rows={rows} />
  ) : (
    <input
      {...common}
      type={type}
      min={min}
      max={max}
      step={step}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setV(value);
      }}
    />
  );
}

export const linesOf = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
