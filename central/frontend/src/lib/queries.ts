import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, getPage, qs, send } from "./api";
import type { ActivationCodeItem, ActivityItem, DashboardData, FeaturesView, InstallationView, ProvisionInput, ProvisionResult, ProvisioningView, School, SchoolDetail, SchoolInput, SchoolStatus, SubscriptionView } from "./types";

export const useDashboard = () => useQuery({ queryKey: ["dashboard"], queryFn: () => get<DashboardData>("/dashboard") });

export interface SchoolFilters { search?: string; status?: string; subscription?: string; page?: number }
export const useSchools = (f: SchoolFilters) =>
  useQuery({ queryKey: ["schools", f], queryFn: () => getPage<School>(`/schools${qs({ ...f, limit: 15 })}`), placeholderData: keepPreviousData });
export const useSchool = (id: number) => useQuery({ queryKey: ["school", id], queryFn: () => get<SchoolDetail>(`/schools/${id}`) });
export const useFeatures = (id: number) => useQuery({ queryKey: ["features", id], queryFn: () => get<FeaturesView>(`/schools/${id}/features`) });
export const useInstallation = (id: number) => useQuery({ queryKey: ["installation", id], queryFn: () => get<InstallationView>(`/schools/${id}/installation`), refetchInterval: 30_000 });
export const useProvisioning = (id: number) => useQuery({ queryKey: ["provisioning", id], queryFn: () => get<ProvisioningView>(`/schools/${id}/provisioning`), refetchInterval: 15_000 });
export const useCodes = (id: number) => useQuery({ queryKey: ["codes", id], queryFn: () => get<ActivationCodeItem[]>(`/schools/${id}/activation-codes`) });
export const useActivity = (f: { schoolId?: number; action?: string; page?: number }) =>
  useQuery({ queryKey: ["activity", f], queryFn: () => getPage<ActivityItem>(`/activity${qs({ ...f, limit: 20 })}`), placeholderData: keepPreviousData });

/** After any change, everything that may show it is refreshed (lists, dashboard, the school, the log). */
export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => Promise.all(["dashboard", "schools", "school", "features", "codes", "activity", "installation", "provisioning"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export const useCreateSchool = () => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (v: SchoolInput) => send<School>("POST", "/schools", v), onSuccess: inv }); };
export const useUpdateSchool = (id: number) => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (v: SchoolInput) => send<School>("PUT", `/schools/${id}`, v), onSuccess: inv }); };
export const useChangeStatus = (id: number) => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (v: { status: SchoolStatus; reason?: string }) => send<School>("PATCH", `/schools/${id}/status`, v), onSuccess: inv }); };
export const useSaveSubscription = (id: number) => {
  const inv = useInvalidateAll();
  return useMutation({ mutationFn: (v: { status: string; planName: string; startsAt: string; endsAt: string; notes: string }) => send<SubscriptionView>("PUT", `/schools/${id}/subscription`, v), onSuccess: inv });
};
export const useSaveFeatures = (id: number) => {
  const inv = useInvalidateAll();
  return useMutation({ mutationFn: (changes: { moduleKey: string; role: string; enabled: boolean }[]) => send<FeaturesView & { changed: number }>("PUT", `/schools/${id}/features`, { changes }), onSuccess: inv });
};
export const useCreateCode = (id: number) => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (v: { expiresInDays: number }) => send<ActivationCodeItem & { code: string }>("POST", `/schools/${id}/activation-codes`, v), onSuccess: inv }); };
export const useRevokeCode = () => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (codeId: number) => send<ActivationCodeItem>("POST", `/activation-codes/${codeId}/revoke`), onSuccess: inv }); };
export const useInstallationAction = (id: number, action: "disable" | "enable" | "reset") => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (body?: { reason?: string }) => send<InstallationView>("POST", `/schools/${id}/installation/${action}`, body), onSuccess: inv }); };
/** Creates the school's isolated installation. Takes a while (container + migrations); the result may carry the one-time admin password. */
export const useProvision = (id: number) => { const inv = useInvalidateAll(); return useMutation({ mutationFn: (v: ProvisionInput) => send<ProvisionResult>("POST", `/schools/${id}/provision`, v), onSettled: inv }); };
