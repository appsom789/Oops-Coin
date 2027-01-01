// OOPS COIN pre-production admin session verifier.
// Uses the Firebase user's ID token; never accepts a UID or role from the browser.
const PROJECT_ID = "oops-coin";
const API_KEY = "AIzaSyCt1kVQRO-P6OXU5r2QbVE09OYWB-bx3oA";

const json = (statusCode, body) => ({
  statusCode,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
  body: JSON.stringify(body),
});

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { ok: false, error: "method-not-allowed" });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { ok: false, error: "invalid-json" });
  }

  const idToken = typeof body.idToken === "string" ? body.idToken.trim() : "";
  if (!idToken || idToken.length > 10000) {
    return json(401, { ok: false, error: "missing-id-token" });
  }

  try {
    // Ask Firebase Authentication to validate the ID token and return its UID.
    const identityResponse = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!identityResponse.ok) {
      return json(401, { ok: false, error: "invalid-or-expired-session" });
    }

    const identity = await identityResponse.json();
    const user = identity.users?.[0];
    if (!user?.localId || user.disabled === true) {
      return json(401, { ok: false, error: "account-disabled-or-unavailable" });
    }

    // Read the caller's own admin marker using the caller's token.
    // Firestore Security Rules remain the authorization boundary.
    const documentUrl =
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(user.localId)}`;
    const documentResponse = await fetch(documentUrl, {
      headers: { authorization: `Bearer ${idToken}` },
    });

    if (documentResponse.status === 404 || documentResponse.status === 403) {
      return json(403, { ok: false, error: "admin-marker-not-authorized" });
    }
    if (!documentResponse.ok) {
      return json(502, { ok: false, error: "admin-record-check-failed" });
    }

    const document = await documentResponse.json();
    const fields = document.fields || {};
    const role = fields.role?.stringValue;
    const active = fields.active?.booleanValue;

    if (role !== "admin" || active !== true) {
      return json(403, { ok: false, error: "admin-inactive-or-invalid-role" });
    }

    return json(200, {
      ok: true,
      uid: user.localId,
      email: user.email || null,
      role: "admin",
      active: true,
    });
  } catch {
    return json(502, { ok: false, error: "backend-verification-unavailable" });
  }
}
