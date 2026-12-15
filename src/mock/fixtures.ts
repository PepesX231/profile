// Fake data for the UI kit. Everything here is invented: edit freely to try other layouts
// (more/fewer projects, long names, no friends, unpaid courses ...).
import type { AggregateMember, MemberGameAppearance } from "@/app/go/lib/members";

// Course pictures: art and game screenshots from hamsterhub.co (no photos of people).
const COURSES = [
  { no: "615757", name: "AI Kickoff", image: "ko-scene" },
  { no: "615755", name: "Portfolio Camp for TCAS-1", image: "work-stressstrike" },
  { no: "615754", name: "Port Express", image: "work-hot-hot-hot" },
  { no: "615753", name: "Hallow Open Hub", image: "work-midnight-at-roadside" },
  { no: "615752", name: "Final Dojo", image: "work-slash-speed" },
  { no: "615751", name: "AI Kickstarter Camp For TCAS SS2", image: "afo-hero" },
  { no: "615750", name: "All For One University", image: "w-quest-town" },
];

const game = (n: number, title: string, event: string, extra: Partial<MemberGameAppearance> = {}): MemberGameAppearance => ({
  id: `game-${n}`, title, posterSrc: `/mock/poster-${n}.svg`, iconSrc: `/mock/icon-${n}.svg`, event,
  teamName: "ทีมตัวอย่าง", role: "Developer", description: "คำอธิบายผลงานตัวอย่างสำหรับทดสอบหน้าตา",
  stats: { complexity: 7, creativity: 8, completeness: 6, fun: 9 }, achievements: [],
  teamMembers: [{ name: "สมชาย ตัวอย่าง", username: "ชาย", roles: ["Developer"] }, { name: "สมหญิง ตัวอย่าง", username: "หญิง", roles: ["Designer"] }],
  ...extra,
});

export const DEMO_MEMBER: AggregateMember = {
  slug: "demo", username: "ชาย", name: "สมชาย ตัวอย่าง", profileSrc: "", roles: [],
  games: [
    game(1, "Space Hamster", "AI Kickoff", { featured: true, description: "เกมยานอวกาศหลบอุกกาบาต ทำด้วย Unity เขียนโค้ดภาษา C#" }),
    game(2, "Bakery Rush", "Portfolio Camp for TCAS-1", { description: "เกมร้านขนมปังแข่งกับเวลา ทำด้วย Godot" }),
    game(3, "Maze Runner", "Port Express", { description: "เกมหาทางออกจากเขาวงกต ทำด้วย Unity และ C# วาดฉากด้วย Aseprite" }),
    game(4, "Pixel Pets", "Final Dojo", { description: "เกมเลี้ยงสัตว์พิกเซล ทำด้วย Unity เขียน C#" }),
  ],
  reports: [
    { id: "rep-1", courseId: "615752", eventName: "Final Dojo", evaluatedAt: "2026-11-20T00:00:00.000Z", report: "แก้บั๊กเองได้ คิดระบบเกมเป็นขั้นตอน เพื่อนในทีมพึ่งพาได้ ช่วงท้ายค่ายช่วยเพื่อนต่อฉากจนเสร็จทันเวลา" },
    { id: "rep-2", courseId: "615757", eventName: "AI Kickoff", evaluatedAt: "2026-10-02T00:00:00.000Z", report: "กล้าถามและลองเอง ใช้ AI ช่วยคิดไอเดียเกมได้เร็ว นำเสนอผลงานหน้าห้องได้ชัด" },
  ],
  certificates: [{ id: "cert-1", courseId: "615752", eventName: "Final Dojo", fileUrl: "/mock/certificate.svg", issuedAt: "2026-11-20T00:00:00.000Z" }],
  projectsCount: 4, visitsCount: 0, questsCount: 0,
  invitedCount: 4, referralCode: "DEMO", coins: 88, rank: "Member", override: null,
  learnerScores: { spirit: 9, power: 7, creative: 8, empathy: 6, communicate: 7 },
  profileCustomization: { website: "", nowBuilding: "เกมเล่นพร้อมกัน 4 คน บน Unity", crestTone: "orange", banner: { mode: "auto" } },
};

export const ENROLLMENTS = COURSES.map((c, i) => ({
  id: `enr-${i + 1}`,
  status: "confirmed",
  course: { id: `course-${i + 1}`, no: c.no, name: c.name, image: `/mock/courses/${c.image}.webp`, date: `${10 + i} ม.ค. 2570`, time: "10:00-16:00" },
  certificate: c.name === "Final Dojo" ? { certId: "CERT-0001", issuedAt: "2026-11-20T00:00:00.000Z", fileUrl: "/mock/certificate.svg", verifyUrl: "#" } : null,
  payment: c.name === "AI Kickoff" ? { status: "waived", totalAmount: 0, amountPaid: 0, balance: 0 }
    : c.name === "Port Express" ? { status: "partial", totalAmount: 4900, amountPaid: 2000, balance: 2900, installments: [{ sequence: 1, amount: 2000, status: "paid" }, { sequence: 2, amount: 2900, dueAt: "2027-01-05T00:00:00.000Z", status: "pending" }] }
    : { status: "paid", totalAmount: 2900, amountPaid: 2900, balance: 0 },
  actionHref: c.name === "Port Express" ? "#pay" : undefined,
}));

const NAMES = ["ฟ้า", "ต้น", "มายด์", "บอส", "เจน", "นนท์", "พลอย", "เก่ง"];
const friend = (k: number) => ({ nick: NAMES[k], avatar: k % 3 === 2 ? "" : `/mock/avatar-${(k % 7) + 1}.svg`, status: k === 4 ? "pending" : "confirmed" });

export const REFERRALS = {
  success: true,
  code: "DEMO",
  courses: [
    { courseNo: "615757", confirmed: 7, pending: 1, friends: NAMES.map((_, k) => friend(k)) },
    { courseNo: "615755", confirmed: 2, pending: 0, friends: [friend(0), friend(1)] },
  ],
  friends: NAMES.map((_, k) => friend(k)),
};
