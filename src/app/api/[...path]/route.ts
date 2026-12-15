// Fake API for the UI kit: fixed answers, nothing is stored and nothing leaves your computer.
import { ENROLLMENTS, REFERRALS } from "@/mock/fixtures";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function GET(request: Request) {
  const path = new URL(request.url).pathname;
  if (path === "/api/profile/me/enrollments") return json({ success: true, enrollments: ENROLLMENTS });
  if (path === "/api/profile/referrals") return json(REFERRALS);
  return json({ success: false, error: "ไม่มีในชุดตัวอย่าง" }, 404);
}

// Saves (edit account, website link ...) just say OK so the screens can be tried.
const ok = async () => json({ success: true });
export { ok as POST, ok as PATCH, ok as DELETE };
