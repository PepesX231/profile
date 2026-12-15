import { Prompt, Poppins } from "next/font/google";
import { ProfileFigmaClient } from "@/app/profile/figma-ui/ProfileFigmaClient";
import { DEMO_MEMBER } from "@/mock/fixtures";

const prompt = Prompt({ variable: "--font-prompt", subsets: ["latin", "thai"], weight: ["300", "400", "500", "600", "700"] });
const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: ["300", "400", "500", "600", "700", "800", "900"] });

// Same wrapper as the real page. Open /profile/me?view=account for the account page.
export default async function ProfileMe({ searchParams }: { searchParams?: Promise<{ view?: string }> }) {
  const params = await searchParams;
  return (
    <div className={`${prompt.variable} ${poppins.variable}`}>
      <ProfileFigmaClient member={DEMO_MEMBER} initialView={params?.view === "account" ? "account" : "profile"} publicProfileUrl="/profile/demo" />
    </div>
  );
}
