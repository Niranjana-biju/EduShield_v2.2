import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where,
  orderBy,
  QueryConstraint
} from 'firebase/firestore';
import { db } from '../firebase';
import { 
  SEED_PLANS, 
  SEED_UNIVERSITIES, 
  SEED_STUDENTS, 
  SEED_POLICIES, 
  SEED_CLAIMS, 
  SEED_AUDITS, 
  SEED_NOTIFICATIONS, 
  DEMO_USERS 
} from '../utils/seedData';
import {
  SEED_ENTERPRISE_PRODUCTS,
  SEED_ENTERPRISE_VERSIONS
} from '../utils/enterpriseSeedData';
import { 
  Quote, 
  EducationPolicy, 
  EducationClaim, 
  Student, 
  University, 
  InsurancePlan, 
  InsuranceProduct,
  PolicyVersion,
  PolicyTransaction,
  AuditLog, 
  NotificationItem, 
  UserProfile 
} from '../models/insurance';

const STORAGE_KEYS = {
  PLANS: 'edushield_plans',
  PRODUCTS: 'edushield_insurance_products',
  VERSIONS: 'edushield_policy_versions',
  TRANSACTIONS: 'edushield_policy_transactions',
  UNIVERSITIES: 'edushield_universities',
  STUDENTS: 'edushield_students',
  QUOTES: 'edushield_quotes',
  POLICIES: 'edushield_policies',
  CLAIMS: 'edushield_claims',
  AUDITS: 'edushield_audits',
  NOTIFICATIONS: 'edushield_notifications',
  USERS: 'edushield_users',
};

// Initialize local storage seeds if not yet populated
function ensureLocalSeed() {
  if (typeof window === 'undefined') return;
  if (!localStorage.getItem(STORAGE_KEYS.PLANS)) {
    localStorage.setItem(STORAGE_KEYS.PLANS, JSON.stringify(SEED_PLANS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.PRODUCTS)) {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(SEED_ENTERPRISE_PRODUCTS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.VERSIONS)) {
    localStorage.setItem(STORAGE_KEYS.VERSIONS, JSON.stringify(SEED_ENTERPRISE_VERSIONS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.TRANSACTIONS)) {
    localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify([]));
  }
  if (!localStorage.getItem(STORAGE_KEYS.UNIVERSITIES)) {
    localStorage.setItem(STORAGE_KEYS.UNIVERSITIES, JSON.stringify(SEED_UNIVERSITIES));
  }
  if (!localStorage.getItem(STORAGE_KEYS.STUDENTS)) {
    localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(SEED_STUDENTS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.POLICIES)) {
    localStorage.setItem(STORAGE_KEYS.POLICIES, JSON.stringify(SEED_POLICIES));
  }
  if (!localStorage.getItem(STORAGE_KEYS.CLAIMS)) {
    localStorage.setItem(STORAGE_KEYS.CLAIMS, JSON.stringify(SEED_CLAIMS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.AUDITS)) {
    localStorage.setItem(STORAGE_KEYS.AUDITS, JSON.stringify(SEED_AUDITS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(SEED_NOTIFICATIONS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.USERS)) {
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(DEMO_USERS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.QUOTES)) {
    localStorage.setItem(STORAGE_KEYS.QUOTES, JSON.stringify([]));
  }
}

ensureLocalSeed();

export function sanitizeClaim(raw: any): EducationClaim {
  if (!raw || typeof raw !== 'object') return raw;
  return {
    ...raw,
    claimType: raw.claimType || raw.type || raw.eventType || 'CRITICAL_ILLNESS',
    status: raw.status || 'UNDER_REVIEW',
    requestedAmount: Number(raw.requestedAmount) || 0,
    eligibleAmount: Number(raw.eligibleAmount) || Number(raw.requestedAmount) || 0,
    approvedAmount: Number(raw.approvedAmount) || 0,
    readinessScore: Number(raw.readinessScore) || 0,
    claimNumber: raw.claimNumber || `CLM-${String(raw.id || '').slice(-6)}`,
    studentName: raw.studentName || 'Student',
    universityName: raw.universityName || 'University',
    guardianName: raw.guardianName || 'Parent / Guardian',
    documents: Array.isArray(raw.documents)
      ? raw.documents.map((doc: any) => {
          const explicitStatus = doc?.verificationStatus;
          const verificationStatus =
            explicitStatus === 'VERIFIED' || explicitStatus === 'REJECTED' || explicitStatus === 'PENDING'
              ? explicitStatus
              : doc?.verifiedByOfficer
                ? 'VERIFIED'
                : 'PENDING';
          return {
            ...doc,
            verifiedByOfficer: verificationStatus === 'VERIFIED',
            verificationStatus
          };
        })
      : [],
    reviews: Array.isArray(raw.reviews) ? raw.reviews : [],
    readinessChecklist: Array.isArray(raw.readinessChecklist) ? raw.readinessChecklist : []
  };
}

export class Repository<T extends { id: string }> {
  private collectionName: string;
  private storageKey: string;
  private sanitizer?: (item: any) => T;

  constructor(collectionName: string, storageKey: string, sanitizer?: (item: any) => T) {
    this.collectionName = collectionName;
    this.storageKey = storageKey;
    this.sanitizer = sanitizer;
  }

  private getLocal(): T[] {
    try {
      const data = localStorage.getItem(this.storageKey);
      const parsed = data ? JSON.parse(data) : [];
      return this.sanitizer ? parsed.map(this.sanitizer) : parsed;
    } catch {
      return [];
    }
  }

  private setLocal(items: T[]): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(items));
    } catch (e) {
      console.warn(`Local storage write failed for ${this.storageKey}`, e);
    }
  }

  getLocalOnly(): T[] {
    return this.getLocal();
  }

  upsertLocal(item: T): void {
    const local = this.getLocal();
    const existingIndex = local.findIndex(i => i.id === item.id);
    if (existingIndex >= 0) {
      local[existingIndex] = item;
    } else {
      local.unshift(item);
    }
    this.setLocal(local);
  }

  async queryByField(field: string, value: any): Promise<T[]> {
    if (value === undefined || value === null || value === '') {
      return [];
    }
    try {
      const colRef = collection(db, this.collectionName);
      const q = query(colRef, where(field, '==', value));
      const snapshot = await getDocs(q);
      const firestoreItems = snapshot.docs.map((d: any) => {
        const raw = { ...d.data(), id: d.id };
        return this.sanitizer ? this.sanitizer(raw) : (raw as T);
      });
      const local = this.getLocal();
      // Replace cached entries matching this query filter with authoritative Firestore results
      const otherLocal = local.filter((item: any) => item[field] !== value);
      this.setLocal([...firestoreItems, ...otherLocal]);
      return firestoreItems;
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        console.error(`Firestore permission denied querying ${this.collectionName} by ${field}:`, err);
      } else {
        console.warn(`Firestore queryByField fallback for ${this.collectionName}.${field}:`, err);
      }
      const local = this.getLocal();
      return local.filter((item: any) => item[field] === value);
    }
  }

  async queryByIn(field: string, values: any[]): Promise<T[]> {
    const cleanValues = Array.from(new Set(values.filter(v => v !== undefined && v !== null && v !== '')));
    if (cleanValues.length === 0) return [];
    const chunk = cleanValues.slice(0, 30);
    try {
      const colRef = collection(db, this.collectionName);
      const q = query(colRef, where(field, 'in', chunk));
      const snapshot = await getDocs(q);
      const firestoreItems = snapshot.docs.map((d: any) => {
        const raw = { ...d.data(), id: d.id };
        return this.sanitizer ? this.sanitizer(raw) : (raw as T);
      });
      const local = this.getLocal();
      const mergedMap = new Map<string, T>();
      local
        .filter((item: any) => chunk.includes(item[field]))
        .forEach(item => mergedMap.set(item.id, item));
      firestoreItems.forEach(item => mergedMap.set(item.id, item));
      return Array.from(mergedMap.values());
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        console.error(`Firestore permission denied querying ${this.collectionName} (${field} in ...):`, err);
      } else {
        console.warn(`Firestore queryByIn fallback for ${this.collectionName}.${field}:`, err);
      }
      const local = this.getLocal();
      return local.filter((item: any) => chunk.includes(item[field]));
    }
  }

  async queryByFilters(constraints: QueryConstraint[], localPredicate: (item: T) => boolean): Promise<T[]> {
    try {
      const colRef = collection(db, this.collectionName);
      const q = query(colRef, ...constraints);
      const snapshot = await getDocs(q);
      const firestoreItems = snapshot.docs.map((d: any) => {
        const raw = { ...d.data(), id: d.id };
        return this.sanitizer ? this.sanitizer(raw) : (raw as T);
      });
      const local = this.getLocal();
      const mergedMap = new Map<string, T>();
      local.filter(localPredicate).forEach(item => mergedMap.set(item.id, item));
      firestoreItems.forEach(item => mergedMap.set(item.id, item));
      return Array.from(mergedMap.values());
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        console.error(`Firestore permission denied querying ${this.collectionName}:`, err);
      } else {
        console.warn(`Firestore queryByFilters fallback for ${this.collectionName}:`, err);
      }
      return this.getLocal().filter(localPredicate);
    }
  }

  async getAll(): Promise<T[]> {
    try {
      const colRef = collection(db, this.collectionName);
      const snapshot = await getDocs(colRef);
      if (!snapshot.empty) {
        const firestoreItems = snapshot.docs.map((d: any) => {
          const raw = { ...d.data(), id: d.id };
          return this.sanitizer ? this.sanitizer(raw) : (raw as T);
        });
        const local = this.getLocal();
        // Merge: combine Firestore items with locally stored items by ID.
        // Firestore takes precedence for overlapping IDs, but local non-synced items are preserved.
        const mergedMap = new Map<string, T>();
        local.forEach(item => mergedMap.set(item.id, item));
        firestoreItems.forEach(item => mergedMap.set(item.id, item));
        const merged = Array.from(mergedMap.values());
        this.setLocal(merged);
        return merged;
      }
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        console.error(`Firestore permission denied reading ${this.collectionName}:`, err);
      } else {
        console.warn(`Firestore read fallback to local cache for ${this.collectionName}:`, err);
      }
    }
    return this.getLocal();
  }

  async getById(id: string): Promise<T | null> {
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const raw = { ...snap.data(), id: snap.id };
        const item = this.sanitizer ? this.sanitizer(raw) : (raw as T);
        // Keep local cache fresh with the latest document
        const local = this.getLocal();
        const idx = local.findIndex(i => i.id === id);
        if (idx >= 0) {
          local[idx] = item;
        } else {
          local.unshift(item);
        }
        this.setLocal(local);
        return item;
      }
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        console.error(`Firestore permission denied reading ${this.collectionName}/${id}:`, err);
      } else {
        console.warn(`Firestore getById fallback for ${this.collectionName}/${id}:`, err);
      }
    }
    const local = this.getLocal();
    return local.find(i => i.id === id) || null;
  }

  async create(item: T): Promise<T> {
    try {
      const docRef = doc(db, this.collectionName, item.id);
      await setDoc(docRef, item, { merge: true });
    } catch (err: any) {
      if (err?.code === 'permission-denied' || err?.code === 'unauthenticated') {
        console.error(`Firestore write denied for ${this.collectionName}/${item.id}:`, err);
        throw new Error(`Permission denied saving record to ${this.collectionName}: ${err.message || 'Verify Firestore security rules and account permissions.'}`);
      }
      console.warn(`Firestore write warning for ${this.collectionName}:`, err);
    }

    this.upsertLocal(item);
    return item;
  }

  async update(id: string, updates: Partial<T>): Promise<T | null> {
    try {
      const docRef = doc(db, this.collectionName, id);
      await updateDoc(docRef, updates as any);
    } catch (err: any) {
      if (err?.code === 'permission-denied' || err?.code === 'unauthenticated') {
        console.error(`Firestore update denied for ${this.collectionName}/${id}:`, err);
        throw new Error(`Permission denied updating record in ${this.collectionName}: ${err.message || 'Verify Firestore security rules and account permissions.'}`);
      }
      if (err?.code === 'not-found' && ['educationClaims', 'educationPolicies', 'quotes', 'students'].includes(this.collectionName)) {
        console.error(`Firestore document not found for ${this.collectionName}/${id}:`, err);
        throw new Error(`Record ${id} was not found in Firestore ${this.collectionName}.`);
      }
      console.warn(`Firestore update warning for ${this.collectionName}/${id}:`, err);
    }

    const local = this.getLocal();
    const index = local.findIndex(i => i.id === id);
    let updated: T;
    if (index === -1) {
      updated = { id, ...updates } as T;
      local.unshift(updated);
    } else {
      updated = { ...local[index], ...updates };
      local[index] = updated;
    }
    this.setLocal(local);
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    try {
      const docRef = doc(db, this.collectionName, id);
      await deleteDoc(docRef);
    } catch (err: any) {
      if (err?.code === 'permission-denied' || err?.code === 'unauthenticated') {
        console.error(`Firestore delete denied for ${this.collectionName}/${id}:`, err);
        throw new Error(`Permission denied deleting record from ${this.collectionName}: ${err.message || 'Verify Firestore security rules and account permissions.'}`);
      }
      console.warn(`Firestore delete warning for ${this.collectionName}/${id}:`, err);
    }

    const local = this.getLocal();
    const filtered = local.filter(i => i.id !== id);
    this.setLocal(filtered);
    return true;
  }

  async findBy(field: keyof T, value: any): Promise<T[]> {
    const local = this.getLocal();
    return local.filter(item => item[field] === value);
  }
}

// Export Singleton Repositories
export const PlansRepo = new Repository<InsurancePlan>('insurancePlans', STORAGE_KEYS.PLANS);
export const ProductsRepo = new Repository<InsuranceProduct>('insuranceProducts', STORAGE_KEYS.PRODUCTS);
export const PolicyVersionsRepo = new Repository<PolicyVersion>('policyVersions', STORAGE_KEYS.VERSIONS);
export const PolicyTransactionsRepo = new Repository<PolicyTransaction>('policyTransactions', STORAGE_KEYS.TRANSACTIONS);
export const UniversitiesRepo = new Repository<University>('universities', STORAGE_KEYS.UNIVERSITIES);
export const StudentsRepo = new Repository<Student>('students', STORAGE_KEYS.STUDENTS);
export const QuotesRepo = new Repository<Quote>('quotes', STORAGE_KEYS.QUOTES);
export const PoliciesRepo = new Repository<EducationPolicy>('educationPolicies', STORAGE_KEYS.POLICIES);
export const ClaimsRepo = new Repository<EducationClaim>('educationClaims', STORAGE_KEYS.CLAIMS, sanitizeClaim);
export const AuditsRepo = new Repository<AuditLog>('auditLogs', STORAGE_KEYS.AUDITS);
export const NotificationsRepo = new Repository<NotificationItem>('notifications', STORAGE_KEYS.NOTIFICATIONS);
export const UsersRepo = new Repository<UserProfile>('users', STORAGE_KEYS.USERS);
