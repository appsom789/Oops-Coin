import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

export function getAdminApp() {
  if (getApps().length) return getApps()[0];
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) {
    const error = new Error("firebase-admin-environment-not-configured");
    error.statusCode = 503;
    throw error;
  }
  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId
  });
}

export async function requireAdmin(event) {
  const header = event.headers?.authorization || event.headers?.Authorization || "";
  const match = /^Bearer\\s+(.+)$/i.exec(header);
  if (!match) {
    const error = new Error("missing-admin-token");
    error.statusCode = 401;
    throw error;
  }
  const app = getAdminApp();
  const decoded = await getAuth(app).verifyIdToken(match[1], true);
  const marker = await getFirestore(app).doc("admins/" + decoded.uid).get();
  const data = marker.exists ? marker.data() : null;
  if (!data || data.role !== "admin" || data.active !== true) {
    const error = new Error("admin-inactive-or-invalid-role");
    error.statusCode = 403;
    throw error;
  }
  return { app, admin: { uid: decoded.uid, email: decoded.email || null } };
}

export function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    },
    body: JSON.stringify(body)
  };
}
