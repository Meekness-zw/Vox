"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session-cookies";
import { sql } from "@/lib/db";
import { ReviewError, type Change } from "@/lib/follow-ups/model";
import { updateReview } from "@/lib/follow-ups/store";

export async function saveReview(change: Change) {
  const session = await getSession();
  if (!session) return { error: "Sign in again to review quotations." };
  try {
    await updateReview(sql, session, change);
    revalidatePath("/dashboard/follow-ups");
    revalidatePath("/dashboard");
    return { error: "" };
  } catch (error) {
    return {
      error:
        error instanceof ReviewError
          ? error.message
          : "Could not update this quote. Refresh to check its status.",
    };
  }
}
