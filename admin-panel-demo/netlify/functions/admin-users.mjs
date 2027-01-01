import { getAuth } from "firebase-admin/auth";
import { requireAdmin, json } from "./_lib/admin-auth.mjs";

export async function handler(event) {
  if (event.httpMethod !== "GET") return json(405, { ok: false, error: "method-not-allowed" });
  try {
    const { app } = await requireAdmin(event);
    const result = await getAuth(app).listUsers(1000);
    const users = result.users.map(user => ({
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || null,
      phoneNumber: user.phoneNumber || null,
      disabled: user.disabled === true,
      createdAt: user.metadata?.creationTime || null,
      lastSignInAt: user.metadata?.lastSignInTime || null,
      providerIds: (user.providerData || []).map(provider => provider.providerId)
    }));
    return json(200, { ok: true, users, nextPageToken: result.pageToken || null, truncated: Boolean(result.pageToken) });
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 401;
    const safeError = error?.message === "firebase-admin-environment-not-configured"
      ? error.message
      : error?.message === "admin-inactive-or-invalid-role"
        ? error.message
        : error?.message === "missing-admin-token"
          ? error.message
          : "admin-users-unavailable";
    return json(status, { ok: false, error: safeError });
  }
}
