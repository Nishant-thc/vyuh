import { NextResponse } from "next/server";
import { AuthorizationError, assertActiveUser, getCurrentUser } from "@/lib/auth/rbac";
import { getGeminiConfigStatus } from "@/lib/ai/gemini";

export async function GET() {
  try {
    const user = await getCurrentUser();
    assertActiveUser(user);
    return NextResponse.json(getGeminiConfigStatus());
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: "Unable to read Gemini configuration status" },
      { status: 500 }
    );
  }
}
