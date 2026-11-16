"use client";
import { useForm, Controller } from "react-hook-form";
import { toast } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Section } from "@/components/orders/parts";
import { useMoney } from "@/hooks/use-order-details";
import { useEditing } from "@/hooks/use-workspace";
import { formatMoney } from "@/lib/money";
import type { Order } from "@/types/sunroof";

/** Plans as in shared/rules.js and backend sunroof_rules.PLANS (shares in order). Shown, never recalculated here. */
export const PLAN_SHARES: Record<string, string> = {
  SM: "50% booking · 30% production · 20% PDI",
  AVP: "25% booking · 25% EPT · 30% production · 20% PDI",
  Founder: "25% booking · 25% EPT · 30% production · 15% PDI · 5% EHOD",
  Custom: "Uses SM's shares unless you set amounts per gate",
};

type Values = { value: number | null; plan: string; receivedBeforeDesign: number | null };

/** Accounts sets the order value (total payable), the plan, and what Sales collected before Design (audit A-02). */
export function MoneyForm({ order: o, writable }: { order: Order; writable: boolean }) {
  const save = useMoney();
  const form = useForm<Values>({
    values: { value: o.value ?? null, plan: o.plan ?? "", receivedBeforeDesign: o.receivedBeforeDesign ?? null },
    resetOptions: { keepDirtyValues: true },
  });
  useEditing(form.formState.isDirty);
  const plan = form.watch("plan");
  const value = form.watch("value");
  const before = form.watch("receivedBeforeDesign");
  return (
    <Section
      id="money-form"
      title="Order value and plan"
      description="The gates for production, rafter and console dispatch are worked out from these. Only you can change them."
      highlight={!o.value || !o.plan}
    >
      <form
        className="grid gap-3"
        onSubmit={form.handleSubmit(async (v) => {
          const dirty = form.formState.dirtyFields;
          const body: { value?: number; plan?: "SM" | "AVP" | "Founder" | "Custom"; receivedBeforeDesign?: number } = {};
          if (dirty.value && v.value != null) body.value = v.value;
          if (dirty.plan && v.plan) body.plan = v.plan as "SM";
          if (dirty.receivedBeforeDesign && v.receivedBeforeDesign != null) body.receivedBeforeDesign = v.receivedBeforeDesign;
          if (!Object.keys(body).length) {
            toast.info("Nothing to save. To remove an amount, enter 0.");
            form.reset(v);
            return;
          }
          await save.mutateAsync({ orderId: o.id, ...body }).then(() => form.reset(v), () => undefined);
        })}
      >
        <fieldset disabled={!writable} className="grid gap-3 sm:grid-cols-3">
          <legend className="sr-only">Order value and plan</legend>
          <Controller
            control={form.control}
            name="value"
            rules={{ validate: (v) => (v != null && v > 0) || "Enter the total payable." }}
            render={({ field, fieldState }) => (
              <Field label="Order value (total payable)" required error={fieldState.error?.message} hint={value ? formatMoney(value) : undefined}>
                <MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
              </Field>
            )}
          />
          <Field label="Payment plan" required hint={PLAN_SHARES[plan] ?? "Choose the plan Sales agreed"} error={form.formState.errors.plan?.message}>
            <Select {...form.register("plan", { required: "Choose the plan." })}>
              <option value="">Choose a plan</option>
              {Object.keys(PLAN_SHARES).map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </Field>
          <Controller
            control={form.control}
            name="receivedBeforeDesign"
            render={({ field }) => (
              <Field label="Collected by Sales before Design" hint={before ? formatMoney(before) : "Booking money already received; enter 0 if none"}>
                <MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
              </Field>
            )}
          />
        </fieldset>
        {writable && (
          <div className="flex gap-2">
            <Button type="submit" disabled={!form.formState.isDirty} loading={save.isPending}>Save value and plan</Button>
            {form.formState.isDirty && <Button type="button" variant="ghost" onClick={() => form.reset()}>Undo</Button>}
          </div>
        )}
      </form>
    </Section>
  );
}
