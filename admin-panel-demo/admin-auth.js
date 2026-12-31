import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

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
const db = getFirestore(app);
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
async function verifyAdmin(user) {
  const marker = await getDoc(doc(db, "admins", user.uid));
  if (!marker.exists()) return false;
  const data = marker.data();
  return data.role === "admin" && data.active === true;
}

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
  } catch (error) {
    const friendly = {
      "auth/invalid-credential": "Email ya password galat hai.",
      "auth/too-many-requests": "Bahut attempts hue. Thodi der baad try karein.",
      "auth/network-request-failed": "Internet connection check karein."
    };
    showLogin(friendly[error.code] || "Login nahi ho paya. Details aur Firebase setup check karein.");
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
  } catch {
    showMessage("Reset email nahi bhej paye. Email aur Firebase settings check karein.", true);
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
  } catch {
    await signOut(auth);
    showLogin("Admin verification failed. Check Firestore rules and connection.");
  }
});
