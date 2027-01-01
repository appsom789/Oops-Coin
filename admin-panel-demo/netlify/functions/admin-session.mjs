// OOPS COIN trusted admin-session verifier.
// Requires FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY
// as Netlify environment variables. Never place service-account JSON in source.
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const json = (statusCode, body) => ({
  statusCode,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
  body: JSON.stringify(body),
});

function getAdminApp() {
  if (getApps().length) return getApps()[0];
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("firebase-admin-environment-not-configured");
  }
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
}

export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { ok:false, error:"method-not-allowed" });
  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return json(400, { ok:false, error:"invalid-json" }); }

  const idToken = typeof body.idToken === "string" ? body.idToken.trim() : "";
  if (!idToken || idToken.length > 12000) return json(401, { ok:false, error:"missing-id-token" });

  try {
    const app = getAdminApp();
    const decoded = await getAuth(app).verifyIdToken(idToken, true);
    const marker = await getFirestore(app).doc("admins/" + decoded.uid).get();
    const data = marker.exists ? marker.data() : null;
    if (!data || data.role !== "admin" || data.active !== true) {
      return json(403, { ok:false, error:"admin-inactive-or-invalid-role" });
    }
    return json(200, { ok:true, uid:decoded.uid, email:decoded.email || null, role:"admin", active:true });
  } catch (error) {
    const message = error?.message === "firebase-admin-environment-not-configured"
      ? "firebase-admin-environment-not-configured"
      : "invalid-or-unavailable-admin-session";
    return json(message === "firebase-admin-environment-not-configured" ? 503 : 401, { ok:false, error:message });
  }
}
