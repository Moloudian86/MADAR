import { CalendarClock, CheckCircle2, KeyRound, Pencil, Repeat, ShieldOff, SlidersHorizontal, School } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ACTION_LABEL, faDateTime } from "../lib/fa";
import type { ActivityItem } from "../lib/types";

const ICON: Record<string, ReactNode> = {
  SCHOOL_CREATED: <School className="h-4 w-4" />, SCHOOL_UPDATED: <Pencil className="h-4 w-4" />, SCHOOL_STATUS_CHANGED: <Repeat className="h-4 w-4" />,
  ACTIVATION_CODE_CREATED: <KeyRound className="h-4 w-4" />, ACTIVATION_CODE_REVOKED: <ShieldOff className="h-4 w-4" />, FEATURES_CHANGED: <SlidersHorizontal className="h-4 w-4" />, SUBSCRIPTION_CHANGED: <CalendarClock className="h-4 w-4" />,
};

/** A list of owner actions: what, who, when. (Only readable sentences: the server never stores secrets in them.) */
export function ActivityList({ items, showSchool = true }: { items: ActivityItem[]; showSchool?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((a) => (
        <li key={a.id} className="flex items-start gap-3 py-3">
          <span className="mt-0.5 rounded-lg bg-lagoon-tint p-2 text-lagoon-dark" aria-hidden>{ICON[a.action] ?? <CheckCircle2 className="h-4 w-4" />}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink">{a.summary}</p>
            <p className="mt-1 text-xs text-mist">
              {ACTION_LABEL[a.action] ?? a.action} · {a.actorName} · {faDateTime(a.createdAt)}
              {showSchool && a.school && <> · <Link className="text-lagoon-dark hover:underline" to={`/schools/${a.school.id}`}>{a.school.name}</Link></>}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
