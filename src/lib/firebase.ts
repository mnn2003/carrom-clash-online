import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getDatabase, type Database } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyBFHgyqk16_cxG1o7EF2OQ8ksxsjA1ENKk",
  authDomain: "pq-hub-906ed.firebaseapp.com",
  databaseURL: "https://pq-hub-906ed-default-rtdb.firebaseio.com",
  projectId: "pq-hub-906ed",
  storageBucket: "pq-hub-906ed.appspot.com",
  messagingSenderId: "226267686237",
  appId: "1:226267686237:web:6f0583e680ee61cb8534b4",
  measurementId: "G-NX9Z51PMEJ",
};

let initPromise: Promise<{ app: FirebaseApp; db: Database }> | null = null;

export function getFirebase() {
  if (!initPromise) {
    initPromise = (async () => {
      const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
      return { app, db: getDatabase(app) };
    })();
  }
  return initPromise;
}

export async function getDb(): Promise<Database> {
  return (await getFirebase()).db;
}

// Local player identity — no Firebase Auth, no anonymous user.
const UID_KEY = "carrom_uid";
export function getLocalUid(): string {
  if (typeof window === "undefined") return "ssr";
  let id = localStorage.getItem(UID_KEY);
  if (!id) {
    id =
      "u_" +
      Math.random().toString(36).slice(2, 10) +
      Date.now().toString(36);
    localStorage.setItem(UID_KEY, id);
  }
  return id;
}
