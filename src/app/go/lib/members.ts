// UI kit stub: types copied from the real app, plus the one helper the profile page uses. No data, no registry.
export type MemberGameAppearance = {
  id: string;
  title: string;
  posterSrc: string;
  iconSrc: string;
  event: string;
  teamName: string;
  role: string;
  videoUrl?: string;
  description?: string;
  sourceProjectId?: string;
  sourceProjectDbId?: string;
  sourceFileId?: string;
  canEditProject?: boolean;
  featured?: boolean;
  teamMembers?: Array<{
    discordId?: string;
    memberId?: string;
    name: string;
    username?: string;
    profileSrc?: string;
    roles?: string[];
  }>;
  stats?: {
    complexity: number;
    creativity: number;
    completeness: number;
    fun: number;
  };
  achievements?: string[];
};

export type MemberReportRecord = {
  id: string;
  courseId: string;
  eventName: string;
  report: string;
  projectUrl?: string;
  reportChartUrl?: string;
  evaluatedAt?: string | null;
  stats?: {
    spirit?: number | null;
    power?: number | null;
    creative?: number | null;
    empathy?: number | null;
    communicate?: number | null;
    complexity?: number | null;
    creativity?: number | null;
    completeness?: number | null;
    fun?: number | null;
  };
};

export type MemberCertificateRecord = {
  id: string;
  courseId: string;
  eventName: string;
  fileName?: string;
  fileUrl: string;
  issuedAt?: string | null;
};

export type LearnerScores = {
  spirit?: number | null;
  power?: number | null;
  creative?: number | null;
  empathy?: number | null;
  communicate?: number | null;
};

export type ProfileCustomization = {
  displayNickname?: string;
  nowBuilding?: string;
  interestIds?: string[];
  website?: string;
  social?: string;
  crestTone?: "orange" | "lime" | "blue" | "gold";
  equippedAchievementIds?: string[];
  equippedAchievementIdsConfigured?: boolean;
  banner?: {
    mode?: "auto" | "image" | "color";
    color?: string;
    imageUrl?: string;
    overlay?: number;
  };
  avatar?: {
    mode?: "auto" | "image";
    imageUrl?: string;
    presentation?: Record<string, unknown>;
  };
};

export type AggregateMember = {
  slug: string;
  /** Internal member identity, present only in authenticated owner payloads. */
  memberId?: string;
  /** ชื่อเล่น (stored as `username` in JSON / teamMembers for legacy schema). Never a Discord login. */
  username: string;
  /** ชื่อจริง + นามสกุล — from data only, never Discord handle. */
  name: string;
  profileSrc: string;
  roles: string[];
  games: MemberGameAppearance[];
  reports?: MemberReportRecord[];
  certificates?: MemberCertificateRecord[];
  projectsCount: number;
  visitsCount: number;
  questsCount: number;
  invitedCount: number;
  /** Own invite code; only set on /profile/me. */
  referralCode?: string;
  coins: number;
  rank: string;
  override: unknown;
  learnerScores?: LearnerScores;
  profileCustomization?: ProfileCustomization;
};

export const LEGAL_NAME_UNKNOWN_PLACEHOLDER_TH = "ยังไม่ระบุชื่อ-นามสกุล";

export function publicProfileHeadline(member: AggregateMember): string {
  const name = (member.name ?? "").trim();
  if (name && name !== LEGAL_NAME_UNKNOWN_PLACEHOLDER_TH) return name;
  const nick = (member.username ?? "").trim();
  if (nick) return nick;
  return `โปรไฟล์ ${member.slug}`;
}
