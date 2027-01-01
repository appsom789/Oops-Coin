import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCt1kVQRO-P6OXU5r2QbVE09OYWB-bx3oA",
  authDomain: "oops-coin.firebaseapp.com",
  projectId: "oops-coin",
  storageBucket: "oops-coin.firebasestorage.app",
  messagingSenderId: "1063498955123",
  appId: "1:1063498955123:web:ef79488146e12678556d06",
  measurementId: "G-3JKQNJ407B"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const loginView = document.getElementById("loginView");
const adminApp = document.getElementById("adminApp");
const form = document.getElementById("loginForm");
const message = document.getElementById("authMessage");
const loginButton = document.getElementById("loginButton");

function showMessage(text, error = false) {
  message.textContent = text;
  message.style.color = error ? "#b42318" : "#087b43";
}
function showLogin(text = "") {
  loginView.classList.remove("hidden");
  adminApp.classList.add("hidden");
  showMessage(text, Boolean(text));
}
function errorCode(error) {
  return error?.code || error?.name || "unknown-error";
}
async function verifyAdmin(user) {
  const idToken = await user.getIdToken();
  const response = await fetch("/.netlify/functions/admin-session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "admin-backend-verification-failed");
  }
  const result = await response.json();
  return result.ok === true && result.uid === user.uid && result.role === "admin" && result.active === true;
}

async function loadRealUsers(user) {
  const idToken = await user.getIdToken();
  const response = await fetch("/.netlify/functions/admin-users", {
    headers: { authorization: "Bearer " + idToken }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw new Error(result.error || "users-load-failed");
  window.renderRealUsers?.(result.users || [], result.truncated === true);
}
window.adminUserAction = async ({ uid, action, reason }) => {
  const user = auth.currentUser;
  if (!user) throw new Error("admin-not-signed-in");
  const idToken = await user.getIdToken();
  const response = await fetch("/.netlify/functions/admin-user-action", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + idToken },
    body: JSON.stringify({ uid, action, reason, confirm: true })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw new Error(result.error || "user-action-failed");
  return result;
};

window.refreshAdminUsers = async () => {
  const user = auth.currentUser;
  if (!user) throw new Error("admin-not-signed-in");
  await loadRealUsers(user);
};
async function adminApi(path, body) {
 const user=auth.currentUser;if(!user)throw new Error("admin-not-signed-in");
 const token=await user.getIdToken();
 const response=await fetch("/.netlify/functions/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+token,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok||result.ok!==true)throw new Error(result.error||"admin-request-failed");
 return result;
}
window.adminTaskAction=({name,enabled,reason})=>adminApi("admin-task-action",{name,enabled,reason,confirm:true});
window.refreshAdminControls=async()=>{const r=await adminApi("admin-task-state");window.applyServerTaskState?.(r.tasks||{});window.renderServerAuditLogs?.(r.auditLogs||[]);};
window.adminNotificationSend=({title,message,audience,targetUid})=>adminApi("admin-notification-send",{title,message,audience,targetUid,confirm:true});
window.refreshNotificationHistory=async()=>{const r=await adminApi("admin-notification-history");window.renderNotificationHistory?.(r.notifications||[]);};
window.loadAdminNotificationHistory=()=>window.refreshNotificationHistory?.().catch(error=>console.warn("Notification history unavailable:",error.message));



form.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginButton.disabled = true;
  loginButton.textContent = "Checking…";
  showMessage("");
  try {
    await setPersistence(auth, browserLocalPersistence);
    const email = document.getElementById("adminEmail").value.trim();
    const password = document.getElementById("adminPassword").value;
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const allowed = await verifyAdmin(credential.user);
    if (!allowed) {
      await signOut(auth);
      showLogin("This account is not an active administrator.");
      return;
    }
    loginView.classList.add("hidden");
    adminApp.classList.remove("hidden");
    document.getElementById("adminIdentity").textContent = credential.user.email || credential.user.uid;
    loadRealUsers(credential.user).catch(error => window.renderUsersError?.(error.message));
    window.refreshAdminControls?.().catch(error => console.warn("Admin controls unavailable:", error.message));
    window.loadAdminNotificationHistory?.();
  } catch (error) {
    showLogin("Diagnostic error: " + (error?.message || errorCode(error)));
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Secure Login";
  }
});

document.getElementById("resetPassword").addEventListener("click", async () => {
  const email = document.getElementById("adminEmail").value.trim();
  if (!email) return showMessage("Pehle admin email enter karein.", true);
  try {
    await sendPasswordResetEmail(auth, email);
    showMessage("Password reset email bhej diya gaya.");
  } catch (error) {
    showMessage("Reset diagnostic error: " + errorCode(error), true);
  }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
  await signOut(auth);
  showLogin("You have been signed out.");
});

onAuthStateChanged(auth, async (user) => {
  if (!user) return showLogin();
  try {
    const allowed = await verifyAdmin(user);
    if (!allowed) {
      await signOut(auth);
      return showLogin("This account is not an active administrator.");
    }
    loginView.classList.add("hidden");
    adminApp.classList.remove("hidden");
    document.getElementById("adminIdentity").textContent = user.email || user.uid;
    loadRealUsers(user).catch(error => window.renderUsersError?.(error.message));
    window.refreshAdminControls?.().catch(error => console.warn("Admin controls unavailable:", error.message));
    window.loadAdminNotificationHistory?.();
  } catch (error) {
    await signOut(auth);
    showLogin("Admin verification diagnostic error: " + (error?.message || errorCode(error)));
  }
});
