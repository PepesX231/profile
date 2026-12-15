"use client";
// UI kit stub: a fixed fake student. The real file talks to the login API; this one never does.
export type AuthMember = {
  id: string; fullname: string; nick: string; age: string; birthDate?: string; school: string;
  gradeLevel: string; gradeLevelLabel: string; mobile: string; email: string; profileImage: string;
  discordId: string; lineLinked: boolean; lineName: string; lineVerifiedAt: string | null; coins: number; complete: boolean;
};
export const FAKE_MEMBER: AuthMember = {
  id: "demo-member", fullname: "สมชาย ตัวอย่าง", nick: "ชาย", age: "15", birthDate: "2010-04-12T00:00:00.000Z",
  school: "โรงเรียนตัวอย่างวิทยา", gradeLevel: "m3", gradeLevelLabel: "มัธยมศึกษาปีที่ 3", mobile: "0812345678",
  email: "demo@example.com", profileImage: "", discordId: "", lineLinked: false, lineName: "", lineVerifiedAt: null, coins: 88, complete: true,
};
export function useAuth() {
  return { member: FAKE_MEMBER as AuthMember | null, loading: false, refresh: async () => {}, logout: async () => {}, openLoginModal: () => {} };
}
