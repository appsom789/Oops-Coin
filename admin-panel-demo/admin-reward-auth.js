import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  sendPasswordResetEmail, signOut, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCt1kVQRO-P6OXU5r2QbVE09OYWB-bx3oA",
  authDomain: "oops-coin.firebaseapp.com",
  projectId: "oops-coin",
  storageBucket: "oops-coin.firebasestorage.app",
  messagingSenderId: "1063498955123",
  appId: "1:1063498955123:web:ef79488146e12678556d06"
};
const app = initializeApp(firebaseConfig, "oops-coin-admin-reward");
const auth = getAuth(app);
const status = document.getElementById("adminAuthStatus");
const loginView = document.getElementById("adminLogin");
const adminApp = document.getElementById("adminApp");

async function api(action, data = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Admin login required.");
  const token = await user.getIdToken();
  const response = await fetch("/.netlify/functions/admin-api", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
    body: JSON.stringify({ action, data })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.success !== true) throw new Error(result.error || "Admin request failed.");
  return result;
}
window.adminRewardApi = api;
window.adminSignIn = async () => {
  const email = document.getElementById("adminEmail").value.trim();
  const password = document.getElementById("adminPassword").value;
  if (!email || !password) { status.textContent = "Email aur password bharein."; return; }
  const button = document.getElementById("adminLoginButton");
  if (button) button.disabled = true;
  status.textContent = "Secure admin verification…";
  try {
    await setPersistence(auth, browserLocalPersistence);
    await signInWithEmailAndPassword(auth, email, password);
    await api("adminHealth");
    loginView.classList.add("hidden");
    adminApp.classList.remove("hidden");
    status.textContent = "";
    await window.loadUsageRewardControl?.();
  } catch (error) {
    await signOut(auth).catch(() => {});
    status.textContent = error.message || "Admin login failed.";
  } finally { if (button) button.disabled = false; }
};
window.adminResetPassword = async () => {
  const email = document.getElementById("adminEmail").value.trim();
  if (!email) { status.textContent = "Pehle admin email enter karein."; return; }
  try { await sendPasswordResetEmail(auth, email); status.textContent = "Password reset email sent."; }
  catch (error) { status.textContent = error.message || "Reset failed."; }
};
window.adminSignOut = async () => { await signOut(auth); };
onAuthStateChanged(auth, async user => {
  if (!user) { loginView.classList.remove("hidden"); adminApp.classList.add("hidden"); return; }
  try {
    await api("adminHealth");
    loginView.classList.add("hidden");
    adminApp.classList.remove("hidden");
    await window.loadUsageRewardControl?.();
  } catch (error) {
    await signOut(auth);
    loginView.classList.remove("hidden");
    adminApp.classList.add("hidden");
    status.textContent = error.message || "Admin authorization failed.";
  }
});
