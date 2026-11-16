"use client";
import { useState } from "react";
import { Bell, Moon, Plus, Sun } from "lucide-react";
import { Badge } from "./badge";
import { Button } from "./button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./card";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "./dropdown-menu";
import { Field } from "./field";
import { Input } from "./input";
import { MoneyInput } from "./money-input";
import { Select } from "./select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "./sheet";
import { Skeleton } from "./skeleton";
import { StagePill } from "./stage-pill";
import { EmptyState, ErrorState, Notice } from "./states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { Textarea } from "./textarea";
import { toast } from "./toaster";
import { Tooltip } from "./tooltip";
import { STAGES } from "@/lib/stages";
import { formatMoney } from "@/lib/money";

export function UiKit() {
  const [amount, setAmount] = useState<number | null>(15000000);
  const theme = (t: string) => (document.documentElement.dataset.theme = t);
  return (
    <div className="grid gap-8 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-footnote uppercase tracking-wider text-muted-foreground">Design system</p>
          <h1 className="text-title-lg">Sunrooof components</h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => theme("light")}>
            <Sun aria-hidden /> Light
          </Button>
          <Button variant="outline" onClick={() => theme("dark")}>
            <Moon aria-hidden /> Dark
          </Button>
        </div>
      </header>

      <section className="grid gap-3" aria-labelledby="kit-buttons">
        <h2 id="kit-buttons" className="text-headline">Buttons</h2>
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Reject</Button>
          <Button variant="link">Link</Button>
          <Button loading>Saving</Button>
          <Button size="icon" variant="outline" aria-label="Add">
            <Plus aria-hidden />
          </Button>
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="kit-stages">
        <h2 id="kit-stages" className="text-headline">Stage pills (coloured by owner)</h2>
        <div className="flex flex-wrap gap-2">
          {STAGES.map(([key, label], i) => (
            <StagePill key={key} stageKey={key} label={label} step={i + 1} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {(["neutral", "primary", "success", "warning", "danger", "info", "peach", "sky"] as const).map((t) => (
            <Badge key={t} tone={t}>
              {t}
            </Badge>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2" aria-labelledby="kit-forms">
        <h2 id="kit-forms" className="text-headline md:col-span-2">Form controls</h2>
        <Field label="Client email" hint="The approval link goes here." required>
          <Input type="email" placeholder="client@example.com" />
        </Field>
        <Field label="Amount received" error={amount == null ? "Enter a valid amount." : undefined} hint={`Stored as ${amount ?? "—"} paise · ${formatMoney(amount)}`}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Payment milestone">
          <Select defaultValue="production">
            <option value="production">Production</option>
            <option value="rafter">Rafter dispatch</option>
            <option value="dispatch">Console dispatch</option>
          </Select>
        </Field>
        <Field label="Reason" error="A rejection reason is mandatory.">
          <Textarea placeholder="Why is it rejected?" />
        </Field>
        <label className="flex items-center gap-3 text-callout">
          <Checkbox defaultChecked /> PDI required
        </label>
      </section>

      <section className="grid gap-3" aria-labelledby="kit-overlays">
        <h2 id="kit-overlays" className="text-headline">Overlays and feedback</h2>
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Send to factory?</DialogTitle>
                <DialogDescription>The factory is emailed and notified.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline">Cancel</Button>
                <Button>Send</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Order sheet</Button>
            </SheetTrigger>
            <SheetContent header={<SheetTitle className="text-headline">SR-1001 · Aarav Mehta</SheetTitle>}>
              <p className="text-callout text-muted-foreground">Order details go here.</p>
            </SheetContent>
          </Sheet>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">Menu</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>design@sunrooof</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem>Account security</DropdownMenuItem>
              <DropdownMenuItem>Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip content="3 new notifications">
            <Button size="icon" variant="ghost" aria-label="Notifications">
              <Bell aria-hidden />
            </Button>
          </Tooltip>
          <Button variant="secondary" onClick={() => toast.success("Payment confirmed")}>
            Success toast
          </Button>
          <Button variant="secondary" onClick={() => toast.error("A rejection reason is mandatory.")}>
            Error toast
          </Button>
        </div>
        <Notice tone="warning">The third reschedule is flagged to the designer.</Notice>
      </section>

      <section className="grid gap-4 md:grid-cols-3" aria-labelledby="kit-states">
        <h2 id="kit-states" className="text-headline md:col-span-3">States</h2>
        <Card>
          <CardHeader>
            <CardTitle>Loading</CardTitle>
            <CardDescription>Skeleton in the shape of the content</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </CardContent>
          <CardFooter>
            <Button size="sm" variant="ghost">Action</Button>
          </CardFooter>
        </Card>
        <EmptyState title="Nothing to verify" description="Payments the designers send appear here." />
        <ErrorState message="The CRM backend is not running." onRetry={() => undefined} />
      </section>

      <Tabs defaultValue="cards">
        <TabsList aria-label="Views">
          <TabsTrigger value="cards">Cards</TabsTrigger>
          <TabsTrigger value="table">Table</TabsTrigger>
          <TabsTrigger value="kanban">Kanban</TabsTrigger>
        </TabsList>
        <TabsContent value="cards">Cards view</TabsContent>
        <TabsContent value="table">Table view</TabsContent>
        <TabsContent value="kanban">Kanban view</TabsContent>
      </Tabs>
    </div>
  );
}
