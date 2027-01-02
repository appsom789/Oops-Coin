(function () {
  const status = (message) => {
    const el = document.getElementById("adminAuthStatus");
    if (el) el.textContent = message;
  };

  window.adminLogin = async function () {
    const email = document.getElementById("adminEmail").value.trim();
    const password = document.getElementById("adminPassword").value;
    if (!email || !password) {
      status("Email aur password dono bharo.");
      return;
    }
    if (!window.adminApi) {
      status("Firebase abhi ready nahi hai.");
      return;
    }
    try {
      status("Signing in...");
      await window.adminApi.login(email, password);
    } catch (error) {
      status("Login error: " + (error.message || error.code));
    }
  };

  window.adminLogout = async function () {
    try { await window.adminApi.logout(); }
    catch (error) { status("Logout error: " + error.message); }
  };

  window.addEventListener("load", function () {
    try {
      if (!window.firebase) {
        status("Firebase CDN load nahi hua. Internet check karo.");
        return;
      }
      const app = firebase.initializeApp({
        apiKey: "AIzaSyCt1kVQRO-P6OXU5r2QbVE09OYWB-bx3oA",
        authDomain: "oops-coin.firebaseapp.com",
        projectId: "oops-coin",
        storageBucket: "oops-coin.firebasestorage.app",
        messagingSenderId: "1063498955123",
        appId: "1:1063498955123:web:ef79488146e12678556d06"
      });
      const auth = firebase.auth();
      const db = firebase.firestore();






      async function callAdmin(action, data = {}) {
        const user = auth.currentUser;
        if (!user) throw new Error("Login required.");

        const token = await user.getIdToken();
        const res = await fetch("/.netlify/functions/admin-api", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
          },
          body: JSON.stringify({ action, data })
        });

        const result = await res.json();
        if (!res.ok) throw new Error(result.error || "Backend request failed.");
        return result;
      }

      window.adminApi = {
        login: (email, password) =>
          auth.signInWithEmailAndPassword(email, password),
        logout: () => auth.signOut(),
        health: () => callAdmin("adminHealth"),
        listUsers: () => callAdmin("adminListUsers"),
        getTaskState: () => callAdmin("adminGetTaskState"),
        setTaskState: (taskKey, enabled, reason) =>
          callAdmin("adminSetTaskState", { taskKey, enabled, reason }),
        listAuditLogs: (limit = 50) => callAdmin("adminListAuditLogs", { limit }),
        adjustCoins: (targetUid, amount, direction, reason, idempotencyKey) =>
          callAdmin("adminAdjustCoins", {
            targetUid, amount, direction, reason, idempotencyKey
          })
      };

      auth.onAuthStateChanged(async function (user) {
        if (!user) {
          document.getElementById("adminLoginGate")?.classList.remove("hidden");
          status("Firebase ready. Admin email aur password se login karo.");
          return;
        }
        status("Checking admin permission...");
        try {
          const snap = await db.collection("admins").doc(user.uid).get();
          const data = snap.exists ? snap.data() : null;
          if (!data || data.active !== true || data.role !== "admin") {
            await auth.signOut();
            status("DEBUG | UID: " + user.uid + " | Path: " + snap.ref.path + " | Data: " + JSON.stringify(data));
            return;
          }
          document.getElementById("adminLoginGate")?.classList.add("hidden");
          const result = await window.adminApi.health();
          await window.loadUsers();
          status("Connected • " + (result.message || "Admin backend ready"));
          try {
            const savedTasks = await window.adminApi.getTaskState();
            window.applyServerTaskState(savedTasks);
            status("Connected • Task status loaded from server.");
          } catch (taskError) {
            status("Task status load failed: " + (taskError.message || taskError.code));
            console.error(taskError);
          }
        } catch (error) {
          document.getElementById("adminLoginGate")?.classList.remove("hidden");
          status("Backend check failed: " + (error.message || error.code));
        }
      });
    } catch (error) {
      status("Firebase setup error: " + (error.message || error));
      console.error(error);
    }
  });
  console.log("OOPS COIN: COMPAT SDK LOADER");
})();