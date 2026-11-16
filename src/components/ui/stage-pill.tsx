import { Badge } from "./badge";
import { OWNER_LABEL, OWNER_TONE, stageOwner, type Owner } from "@/lib/stages";

/** The order's stage, coloured by whose move it is. Text carries the meaning; colour only groups. */
export function StagePill({
  label,
  stageKey,
  owner,
  step,
  of = 20,
  showOwner,
}: {
  label: string;
  stageKey: string;
  owner?: string;
  step?: number;
  of?: number;
  showOwner?: boolean;
}) {
  const o = ((owner as Owner) in OWNER_TONE ? owner : stageOwner(stageKey)) as Owner;
  return (
    <Badge tone={OWNER_TONE[o]} title={`${label} · ${OWNER_LABEL[o]}${step ? ` · step ${step} of ${of}` : ""}`}>
      {step ? <span className="tabular opacity-80">{step}</span> : null}
      <span className="truncate">{label}</span>
      {showOwner && <span className="opacity-80">· {OWNER_LABEL[o]}</span>}
    </Badge>
  );
}
