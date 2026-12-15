"use client";
import { FAKE_MEMBER } from "./AuthContext";
// UI kit stub of the Navbar/profile auth adapter.
export function useUnifiedAuth() {
  return {
    loading: false, isAuthenticated: true,
    google: { login: () => {}, logout: async () => {}, member: FAKE_MEMBER },
    discord: { username: "" },
    member: FAKE_MEMBER, displayName: FAKE_MEMBER.nick, avatarUrl: "", coins: FAKE_MEMBER.coins,
    logout: async () => {},
  };
}
