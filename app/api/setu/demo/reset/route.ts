import { invalid, withDb } from "@/lib/finale/api";
import { DEMO_BUYER_NAME, ResetError, resetDemo } from "@/lib/finale/demo-seed";

export const dynamic = "force-dynamic";

/** "Reset demo" (behind the passcode or sign-in, like every Setu route). */
export async function POST(request: Request) {
  return withDb(request, async (db) => {
    try {
      return await resetDemo(db);
    } catch (error) {
      if (error instanceof ResetError) throw invalid(`Add a buyer named ${DEMO_BUYER_NAME} first (his phone number is kept on reset).`);
      throw error;
    }
  });
}
