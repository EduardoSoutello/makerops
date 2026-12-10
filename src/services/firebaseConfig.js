import { initializeApp, getApps } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'firebase/auth'
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore'

const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {}

const firebaseConfig = {
  apiKey: String(env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: String(env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: String(env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: String(env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: String(env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: String(env.VITE_FIREBASE_APP_ID || '').trim()
}

export function isFirebaseConfigured() {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId)
}

let appInstance = null
let authInstance = null
let dbInstance = null

export function initFirebase() {
  if (!isFirebaseConfigured()) return { app: null, auth: null, db: null }
  if (!appInstance) {
    appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig)
    authInstance = getAuth(appInstance)
    try {
      dbInstance = initializeFirestore(appInstance, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      })
    } catch {
      dbInstance = getFirestore(appInstance)
    }
  }
  return { app: appInstance, auth: authInstance, db: dbInstance }
}

export function getFirebaseAuth() {
  return initFirebase().auth
}

export function getFirebaseDb() {
  return initFirebase().db
}

export async function loginWithEmail(email, password) {
  const auth = getFirebaseAuth()
  if (!auth) throw new Error('Firebase não configurado.')
  const cred = await signInWithEmailAndPassword(auth, String(email).trim(), password)
  return cred.user
}

export async function registerWithEmail(email, password) {
  const auth = getFirebaseAuth()
  if (!auth) throw new Error('Firebase não configurado.')
  const cred = await createUserWithEmailAndPassword(auth, String(email).trim(), password)
  return cred.user
}

export async function loginWithGoogle() {
  const auth = getFirebaseAuth()
  if (!auth) throw new Error('Firebase não configurado.')
  const provider = new GoogleAuthProvider()
  const cred = await signInWithPopup(auth, provider)
  return cred.user
}

export async function logoutFirebase() {
  const auth = getFirebaseAuth()
  if (!auth) return
  await signOut(auth)
}

export function subscribeAuth(callback) {
  const auth = getFirebaseAuth()
  if (!auth) {
    callback(null)
    return () => {}
  }
  return onAuthStateChanged(auth, callback)
}
