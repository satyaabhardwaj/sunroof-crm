"use client";
import * as React from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, closestCenter, pointerWithin, type CollisionDetection, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/** The column under the pointer; with the keyboard (no pointer), the nearest column. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

export type BoardColumn = { key: string; label: string; hint?: string };

/**
 * A drag-and-drop pipeline (@dnd-kit/core). Cards move only where `canDrop` says; a drop calls `onMove`.
 * Mouse: drag. Touch: press and hold, then drag. Keyboard: focus the handle, Space to lift, arrows to move, Space to drop,
 * Escape to cancel. Every move is also available as a button on the card, so dragging is never the only way.
 * While a move saves, the card already shows in its new column (`pending`).
 */
export function PipelineBoard<T extends { id: string }>({
  columns,
  items,
  columnOf,
  canDrop,
  onMove,
  renderCard,
  label,
  pending = {},
  itemLabel,
}: {
  columns: readonly BoardColumn[];
  items: T[];
  columnOf: (item: T) => string | null;
  canDrop: (item: T, from: string, to: string) => string | null;
  onMove: (item: T, from: string, to: string) => void;
  renderCard: (item: T) => React.ReactNode;
  label: string;
  /** item id → column it is moving to (optimistic). */
  pending?: Record<string, string>;
  itemLabel: (item: T) => string;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const [active, setActive] = React.useState<T | null>(null);
  const where = (item: T) => pending[item.id] ?? columnOf(item);
  const colName = (key?: string | number | null) => columns.find((c) => c.key === key)?.label ?? "";
  const byId = (id: string | number) => items.find((i) => i.id === id);

  const announcements: Announcements = {
    onDragStart: ({ active: a }) => `Picked up ${itemLabel(byId(a.id)!)} from ${colName(where(byId(a.id)!))}.`,
    onDragOver: ({ active: a, over }) => {
      const item = byId(a.id);
      if (!item || !over) return "Not over a column.";
      const why = canDrop(item, where(item)!, String(over.id));
      return why ? `Over ${colName(over.id)}: ${why}.` : `Over ${colName(over.id)}: cannot move here.`;
    },
    onDragEnd: ({ active: a, over }) => {
      const item = byId(a.id);
      if (!item || !over) return "Dropped. Nothing changed.";
      return canDrop(item, where(item)!, String(over.id)) ? `Moved ${itemLabel(item)} to ${colName(over.id)}.` : `${colName(over.id)} is not the next step. Nothing changed.`;
    },
    onDragCancel: () => "Move cancelled. Nothing changed.",
  };

  const start = (e: DragStartEvent) => setActive(byId(e.active.id) ?? null);
  const end = (e: DragEndEvent) => {
    setActive(null);
    const item = byId(e.active.id);
    if (!item || !e.over) return;
    const from = where(item)!;
    const to = String(e.over.id);
    if (pending[item.id]) return; // still saving its last move
    if (from !== to && canDrop(item, from, to)) onMove(item, from, to);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={underPointer}
      onDragStart={start}
      onDragEnd={end}
      onDragCancel={() => setActive(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: "To move an order, press Space, use the arrow keys to choose a column, then press Space again. Escape cancels." },
      }}
    >
      <div className="-mx-4 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
        <div className="flex gap-3" role="list" aria-label={label}>
          {columns.map((c) => (
            <Column key={c.key} column={c} allowed={active && !pending[active.id] ? canDrop(active, where(active)!, c.key) : null} dragging={!!active} isSource={!!active && where(active) === c.key}>
              {items.filter((i) => where(i) === c.key).map((i) => (
                <Card key={i.id} id={i.id} label={itemLabel(i)} moving={!!pending[i.id]}>
                  {renderCard(i)}
                </Card>
              ))}
            </Column>
          ))}
        </div>
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
        {active ? <div className="rotate-1 rounded border border-primary bg-surface p-3 shadow-3">{renderCard(active)}</div> : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({ column, allowed, dragging, isSource, children }: { column: BoardColumn; allowed: string | null; dragging: boolean; isSource: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  const count = React.Children.count(children);
  return (
    <section
      ref={setNodeRef}
      role="listitem"
      aria-label={`${column.label}, ${count} order${count === 1 ? "" : "s"}`}
      className={cn(
        "flex w-72 shrink-0 flex-col gap-2 rounded-lg border-2 border-transparent bg-surface-2 p-2 transition-colors duration-fast",
        dragging && allowed && "border-dashed border-primary/60 bg-accent/50",
        dragging && !allowed && !isSource && "opacity-60",
        isOver && allowed && "border-solid border-primary bg-accent",
      )}
    >
      <div className="px-1 pt-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-callout font-semibold">{column.label}</h3>
          <span className="tabular rounded-full bg-surface px-2 text-footnote text-muted-foreground">{count}</span>
        </div>
        <p className="text-caption text-muted-foreground">{dragging && allowed ? `Drop: ${allowed}` : column.hint}</p>
      </div>
      <div className="grid min-h-20 content-start gap-2">{children}</div>
    </section>
  );
}

function Card({ id, label, moving, children }: { id: string; label: string; moving: boolean; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  return (
    <div ref={setNodeRef} className={cn("relative rounded border border-border bg-surface shadow-1", isDragging && "opacity-40", moving && "animate-shimmer")}>
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Move ${label}`}
        className="absolute right-1 top-1 inline-flex size-10 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing [@media(pointer:coarse)]:size-tap"
      >
        <GripVertical className="size-4" aria-hidden />
      </button>
      {children}
    </div>
  );
}
