import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ContactMessageRow, EnrollmentRow, StudentListRow } from "../panelTypes";

/** The list APIs are paginated (max 50 per page). The dashboard reads every page of the SAME endpoints the admin pages use, so no new API is needed. */
const MAX_PAGES = 40;
async function readAll<T>(path: string): Promise<{ rows: T[]; total: number; complete: boolean }> {
  const sep = path.includes("?") ? "&" : "?";
  const first = await api<T[]>(`${path}${sep}limit=50&page=1`);
  const pages = first.meta?.totalPages ?? 1;
  const rest = await Promise.all(Array.from({ length: Math.min(pages, MAX_PAGES) - 1 }, (_, i) => api<T[]>(`${path}${sep}limit=50&page=${i + 2}`)));
  return { rows: [first, ...rest].flatMap((r) => r.data), total: first.meta?.total ?? first.data.length, complete: pages <= MAX_PAGES };
}

export const useAllEnrollments = (enabled: boolean) =>
  useQuery({ queryKey: ["panel", "admin", "dash", "enrollments"], queryFn: () => readAll<EnrollmentRow>("/enrollments"), enabled, staleTime: 60_000 });

export const useAllStudents = (enabled: boolean) =>
  useQuery({ queryKey: ["panel", "admin", "dash", "students"], queryFn: () => readAll<StudentListRow>("/panel/admin/students"), enabled, staleTime: 60_000 });

export const useRecentMessages = (enabled: boolean) =>
  useQuery({ queryKey: ["panel", "admin", "dash", "messages"], queryFn: () => api<{ messages: ContactMessageRow[]; unread: number }>("/contact?limit=6&page=1").then((r) => r.data), enabled, staleTime: 60_000 });
