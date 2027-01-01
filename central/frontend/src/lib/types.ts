export type SchoolStatus = "PENDING" | "ACTIVE" | "SUSPENDED" | "INACTIVE";
export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "EXPIRED" | "CANCELLED";
export type FeatureRole = "ADMIN" | "STAFF" | "TEACHER" | "STUDENT" | "PARENT";
export type CodeStatus = "ACTIVE" | "USED" | "REVOKED" | "EXPIRED";
export type GradingMode = "AUTO" | "OFF" | "DESCRIPTIVE" | "NUMERIC";

export interface PageMeta { page: number; limit: number; total: number; totalPages: number }
export interface Owner { id: number; username: string; displayName: string }

export interface SubscriptionView {
  status: SubscriptionStatus; effectiveStatus: SubscriptionStatus; planName: string | null;
  startsAt: string; endsAt: string; notes: string | null; daysLeft: number; endingSoon: boolean;
}
export interface School {
  id: number; name: string; shortName: string | null; schoolType: string | null; phone: string; email: string | null; address: string | null; city: string | null;
  contactName: string; contactPhone: string | null; contactEmail: string | null; notes: string | null; status: SchoolStatus;
  installationId: string | null; productVersion: string | null; schemaVersion: string | null; lastReportAt: string | null;
  logoUrl?: string | null; primaryColor?: string | null; accentColor?: string | null;
  slogan?: string | null; shortIntro?: string | null; about?: string | null; philosophy?: string | null; storyText?: string | null;
  workingHours?: string | null; principalName?: string | null; experienceYears?: number | null;
  gradingMode?: GradingMode; descriptiveMaxGrade?: number;
  createdAt: string; updatedAt: string; subscription: SubscriptionView | null;
}
export interface SchoolDetail extends School { disabledFeatureCount: number; activationCodeCount: number }
export interface SchoolInput {
  name: string; shortName: string; schoolType: string; phone: string; email: string; address: string; city: string;
  contactName: string; contactPhone: string; contactEmail: string; notes: string;
  logoUrl: string; primaryColor: string; accentColor: string;
  slogan: string; shortIntro: string; about: string; philosophy: string; storyText: string;
  workingHours: string; principalName: string; experienceYears: string;
  gradingMode: GradingMode; descriptiveMaxGrade: string;
}
export interface FeatureModule { key: string; label: string; roles: { role: FeatureRole; enabled: boolean }[]; enabledCount: number; totalCount: number; fullyDisabled: boolean }
export interface FeaturesView { modules: FeatureModule[]; summary: { enabledPairs: number; totalPairs: number; disabledPairs: number; fullyDisabledModules: string[] } }
export interface ActivationCodeItem { id: number; hint: string; status: CodeStatus; expiresAt: string; usedAt: string | null; revokedAt: string | null; createdAt: string; createdBy: string | null }
export interface ActivityItem { id: number; action: string; actorName: string; summary: string; school: { id: number; name: string } | null; createdAt: string }
export interface DashboardData {
  schools: { total: number; active: number; pending: number; suspended: number; inactive: number };
  subscriptions: { endingSoonDays: number; endingSoonCount: number; expiredCount: number; endingSoon: { schoolId: number; schoolName: string; schoolStatus: SchoolStatus; endsAt: string; daysLeft: number; status: SubscriptionStatus }[] };
  recentActivity: ActivityItem[];
}

export type ProvisioningStatus = "PROVISIONING" | "READY" | "FAILED";
/** Automatic installation creation (Task 6.3). No secret is ever in this shape. */
export interface ProvisioningItem {
  id: number; schoolId: number; slug: string; status: ProvisioningStatus; port: number; url: string;
  containerName: string; databaseName: string; adminUsername: string; error: string | null;
  startedAt: string; readyAt: string | null; createdAt: string; updatedAt: string;
}
export interface ProvisioningView { enabled: boolean; provisioning: ProvisioningItem | null }
export interface ProvisionInput { slug: string; adminFirstName: string; adminLastName: string; adminUsername: string; adminPhone?: string }
/** temporaryPassword is present ONLY in the response that created the admin (shown once, stored nowhere). */
export interface ProvisionResult extends ProvisioningItem { temporaryPassword: string | null; adminAlreadyExisted: boolean; alreadyReady: boolean }

export type ConnectionState = "PENDING_ACTIVATION" | "CONNECTED" | "DISCONNECTED" | "DISABLED";
/** Technical facts about the installation of a school. No key, no secret: only a fingerprint of the PUBLIC key. */
export interface InstallationView {
  state: ConnectionState; heartbeatIntervalSec: number; disconnectAfterSec: number; connectConfigured: boolean;
  installation: null | {
    installationId: string; keyFingerprint: string; activatedAt: string; lastSeenAt: string | null; coreVersion: string | null; schemaVersion: string | null;
    appliedConfigVersion: string | null; currentConfigVersion: string; inSync: boolean; disabledAt: string | null; disabledReason: string | null; schoolName: string;
  };
}
