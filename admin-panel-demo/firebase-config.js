import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, setPersistence, browserLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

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
export const auth = getAuth(app);
export const db = getFirestore(app);
export { setPersistence, browserLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail };
