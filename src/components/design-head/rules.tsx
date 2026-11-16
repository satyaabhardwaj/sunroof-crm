"use client";
import { useEffect, useRef, useState } from "react";
import { RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Notice } from "@/components/ui/states";
import { Section } from "@/components/orders/parts";
import { useAllocation, useSkillMatrixImport, useStaffSync } from "@/hooks/use-staff";
import { useEditing } from "@/hooks/use-workspace";
import { formatLakh } from "@/lib/money";
import type { Workspace } from "@/types/sunroof";

/** Allocation rules (Design Head, 14 Nov), the skill matrix sheet, and the read-only Zoho staff lookup. */
export function RulesTab({ ws }: { ws: Workspace }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <AllocationForm ws={ws} />
      <div className="grid content-start gap-4">
        <SkillSheet writable={ws.writable} />
        <ZohoSync writable={ws.writable} />
      </div>
    </div>
  );
}

function AllocationForm({ ws }: { ws: Workspace }) {
  const save = useAllocation();
  const a = ws.allocation;
  const [target, setTarget] = useState<number | null>(a?.monthlyTarget ?? null);
  const [minimum, setMinimum] = useState(a?.minimumSkill ?? 4);
  const [large, setLarge] = useState(a?.largeSquareFeet ? String(a.largeSquareFeet) : "");
  useEffect(() => {
    setTarget(a?.monthlyTarget ?? null);
    setMinimum(a?.minimumSkill ?? 4);
    setLarge(a?.largeSquareFeet ? String(a.largeSquareFeet) : "");
  }, [a?.monthlyTarget, a?.minimumSkill, a?.largeSquareFeet]);
  const dirty = target !== (a?.monthlyTarget ?? null) || minimum !== (a?.minimumSkill ?? 4) || large !== (a?.largeSquareFeet ? String(a.largeSquareFeet) : "");
  useEditing(dirty);
  const error = target == null || target <= 0 ? "Enter a target above zero." : large && !(Number.isInteger(Number(large)) && Number(large) >= 1) ? "Enter whole square feet, or leave it empty." : "";
  return (
    <Section title="Allocation rules" description="First the skill sheet decides who can take an order, then the designer with the most room under their monthly revenue target gets it. Only punched-in designers count when anyone has punched in today.">
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (error || target == null) return;
          save.mutate({ monthlyTarget: target, minimumSkill: minimum, largeSquareFeet: large ? Number(large) : null });
        }}
      >
        <fieldset disabled={!ws.writable} className="grid gap-3">
          <legend className="sr-only">Allocation rules</legend>
          <Field label="Monthly revenue target (everyone)" hint={target ? `${formatLakh(target)}; a designer's own target wins` : undefined} error={target != null && target <= 0 ? error : undefined}>
            <MoneyInput value={target} onChange={setTarget} />
          </Field>
          <Field label="Minimum skill to take an order" hint="Each skill the order needs must be at least this">
            <Select value={minimum} onChange={(e) => setMinimum(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </Field>
          <Field label="Large site from (sq ft)" hint="Orders this big also need the Property size skill. Still to be decided; leave empty until it is." error={large && !(Number.isInteger(Number(large)) && Number(large) >= 1) ? error : undefined}>
            <Input type="number" inputMode="numeric" min={1} value={large} onChange={(e) => setLarge(e.target.value)} />
          </Field>
        </fieldset>
        {ws.writable && <Button type="submit" className="justify-self-start" disabled={!dirty || !!error} loading={save.isPending}>Save rules</Button>}
      </form>
    </Section>
  );
}

function SkillSheet({ writable }: { writable: boolean }) {
  const upload = useSkillMatrixImport();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  return (
    <Section title="Skill matrix sheet" description='Export the Google Sheet as CSV and upload it. Designers are matched by Zoho user ID, then by name; review notes are kept.'>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setName(f.name);
          upload.mutate(await f.text());
        }}
      />
      {writable && (
        <Button variant="outline" className="justify-self-start" loading={upload.isPending} onClick={() => input.current?.click()}>
          <Upload aria-hidden /> Upload CSV
        </Button>
      )}
      {upload.isSuccess && <Notice tone="success">{name} imported. Skills are updated in the Team tab.</Notice>}
    </Section>
  );
}

function ZohoSync({ writable }: { writable: boolean }) {
  const sync = useStaffSync();
  return (
    <Section title="Staff from Zoho" description="Reads active Designers and Installation Managers from Zoho and adds new ones. Nothing is written to Zoho; skills, targets and locations stay as set here.">
      {writable && (
        <Button variant="outline" className="justify-self-start" loading={sync.isPending} onClick={() => sync.mutate()}>
          <RefreshCw aria-hidden /> Read staff from Zoho
        </Button>
      )}
    </Section>
  );
}
