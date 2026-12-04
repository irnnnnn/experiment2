import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getDatabase } from 'firebase/database';
const firebaseConfig = {
 apiKey: 'AIzaSyBU5rOrM9P7V_ZXQd8COtg5uNGgq0z1-aw',
 authDomain: 'smakota-3f0e9.firebaseapp.com',
 databaseURL: 'https://smakota-3f0e9-default-rtdb.europe-west1.firebasedatabase.app',
 projectId: 'smakota-3f0e9',
 storageBucket: 'smakota-3f0e9.firebasestorage.app',
 messagingSenderId: '532035911811',
 appId: '1:532035911811:web:423e2854a89fd24fb61bb6',
 measurementId: 'G-L51VB5CRJS'
};
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
