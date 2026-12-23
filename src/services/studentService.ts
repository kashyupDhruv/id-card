import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Timestamp,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { INSTITUTE, type CourseName } from '../constants/institute';
import { db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import type {
  PublicVerificationRecord,
  StudentRecord,
  StudentRegistrationInput,
  StudentStatus,
  StudentUpdateInput,
} from '../types/student';
import {
  formatRollNumber,
  generateSecureId,
  sanitizeContactNumber,
  sanitizeFullName,
  validateContactNumber,
  validateCourse,
  validatePhotoFile,
  validateStudentName,
} from '../utils/validation';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate();
  }
  return null;
}

function mapStudentDoc(id: string, data: DocumentData): StudentRecord {
  return {
    id,
    fullName: String(data.fullName ?? ''),
    photographURL: String(data.photographURL ?? ''),
    course: String(data.course ?? '') as CourseName,
    contactNumber: String(data.contactNumber ?? ''),
    rollNumber: String(data.rollNumber ?? ''),
    status: data.status === 'disabled' ? 'disabled' : 'active',
    idCardURL: String(data.idCardURL ?? ''),
    qrVerificationToken: String(data.qrVerificationToken ?? ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
  return cleaned || 'photo.jpg';
}

export async function uploadStudentPhoto(studentId: string, file: File): Promise<string> {
  const photoError = validatePhotoFile(file);
  if (photoError) {
    throw new Error(photoError);
  }
  const storagePath = `student-photos/${studentId}/${Date.now()}_${safeFileName(file.name)}`;
  const storageRef = ref(storage, storagePath);
  const snapshot = await uploadBytes(storageRef, file, {
    contentType: file.type || 'image/jpeg',
    cacheControl: 'public,max-age=31536000',
  });
  return getDownloadURL(snapshot.ref);
}

export async function uploadIdCardPng(
  studentId: string,
  rollNumber: string,
  pngBlob: Blob,
): Promise<string> {
  const safeRoll = rollNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  const storagePath = `id-cards/${studentId}/${safeRoll}_${Date.now()}.png`;
  const storageRef = ref(storage, storagePath);
  const snapshot = await uploadBytes(storageRef, pngBlob, {
    contentType: 'image/png',
    cacheControl: 'public,max-age=31536000',
  });
  return getDownloadURL(snapshot.ref);
}

export async function registerStudent(
  input: StudentRegistrationInput,
): Promise<StudentRecord> {
  const fullName = sanitizeFullName(input.fullName);
  const contactNumber = sanitizeContactNumber(input.contactNumber);
  const course = input.course;

  const nameErr = validateStudentName(fullName);
  if (nameErr) throw new Error(nameErr);

  const courseErr = validateCourse(course);
  if (courseErr) throw new Error(courseErr);

  const phoneErr = validateContactNumber(contactNumber);
  if (phoneErr) throw new Error(phoneErr);

  const photoErr = validatePhotoFile(input.photoFile);
  if (photoErr || !input.photoFile) throw new Error(photoErr ?? 'Photograph is required.');

  const studentId = generateSecureId(24);
  const qrVerificationToken = generateSecureId(28);
  const currentYear = new Date().getFullYear();
  const yearKey = String(currentYear);

  // Upload photograph to Firebase Storage first
  const photographURL = await uploadStudentPhoto(studentId, input.photoFile);

  const counterRef = doc(db, 'rollNumberCounters', yearKey);
  const studentRef = doc(db, 'students', studentId);
  const verificationRef = doc(db, 'publicVerifications', qrVerificationToken);

  let allocatedRollNumber = '';

  try {
    allocatedRollNumber = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const lastNumber = counterSnap.exists()
        ? Number(counterSnap.data().lastAllocatedNumber ?? 0)
        : 0;
      const nextNumber = lastNumber + 1;
      const rollNumber = formatRollNumber(currentYear, nextNumber);

      if (counterSnap.exists()) {
        tx.update(counterRef, {
          lastAllocatedNumber: nextNumber,
        });
      } else {
        tx.set(counterRef, {
          year: currentYear,
          lastAllocatedNumber: nextNumber,
        });
      }

      tx.set(verificationRef, {
        token: qrVerificationToken,
        fullName,
        rollNumber,
        course,
        instituteName: INSTITUTE.fullName,
        status: 'active',
        updatedAt: serverTimestamp(),
      });

      tx.set(studentRef, {
        id: studentId,
        fullName,
        photographURL,
        course,
        contactNumber,
        rollNumber,
        status: 'active',
        idCardURL: '',
        qrVerificationToken,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return rollNumber;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${studentId}`);
  }

  return {
    id: studentId,
    fullName,
    photographURL,
    course: course as CourseName,
    contactNumber,
    rollNumber: allocatedRollNumber,
    status: 'active',
    idCardURL: '',
    qrVerificationToken,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

export async function attachIdCardUrl(studentId: string, idCardURL: string): Promise<void> {
  const path = `students/${studentId}`;
  try {
    await updateDoc(doc(db, 'students', studentId), {
      idCardURL,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyStudentByToken(
  token: string,
): Promise<PublicVerificationRecord | null> {
  const cleaned = token.trim();
  if (!cleaned || cleaned.length < 12 || !/^[a-zA-Z0-9_\-]+$/.test(cleaned)) {
    return null;
  }
  const path = `publicVerifications/${cleaned}`;
  try {
    const snap = await getDoc(doc(db, 'publicVerifications', cleaned));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      token: String(data.token ?? cleaned),
      fullName: String(data.fullName ?? ''),
      rollNumber: String(data.rollNumber ?? ''),
      course: String(data.course ?? '') as CourseName,
      instituteName: String(data.instituteName ?? INSTITUTE.fullName),
      status: data.status === 'disabled' ? 'disabled' : 'active',
      updatedAt: toDate(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAllStudents(): Promise<StudentRecord[]> {
  const path = 'students';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(500),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapStudentDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getStudentById(studentId: string): Promise<StudentRecord | null> {
  const path = `students/${studentId}`;
  try {
    const snap = await getDoc(doc(db, 'students', studentId));
    if (!snap.exists()) return null;
    return mapStudentDoc(snap.id, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateStudent(
  student: StudentRecord,
  input: StudentUpdateInput,
): Promise<StudentRecord> {
  const fullName = sanitizeFullName(input.fullName);
  const contactNumber = sanitizeContactNumber(input.contactNumber);
  const course = input.course;

  const nameErr = validateStudentName(fullName);
  if (nameErr) throw new Error(nameErr);

  const courseErr = validateCourse(course);
  if (courseErr) throw new Error(courseErr);

  const phoneErr = validateContactNumber(contactNumber);
  if (phoneErr) throw new Error(phoneErr);

  let photographURL = student.photographURL;
  if (input.photoFile) {
    photographURL = await uploadStudentPhoto(student.id, input.photoFile);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    fullName,
    course,
    contactNumber,
    photographURL,
    status: input.status,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'publicVerifications', student.qrVerificationToken), {
    fullName,
    course,
    status: input.status,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${student.id}`);
  }

  return {
    ...student,
    fullName,
    course: course as CourseName,
    contactNumber,
    photographURL,
    status: input.status,
    updatedAt: new Date(),
  };
}

export async function toggleStudentStatus(
  student: StudentRecord,
  nextStatus: StudentStatus,
): Promise<StudentRecord> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'publicVerifications', student.qrVerificationToken), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${student.id}`);
  }

  return {
    ...student,
    status: nextStatus,
    updatedAt: new Date(),
  };
}

export async function deleteStudentRecord(student: StudentRecord): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'students', student.id));
  batch.delete(doc(db, 'publicVerifications', student.qrVerificationToken));

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${student.id}`);
  }

  // Best-effort cleanup of stored photo and generated ID card
  for (const url of [student.photographURL, student.idCardURL]) {
    if (url && url.startsWith('https://firebasestorage.googleapis.com/')) {
      try {
        await deleteObject(ref(storage, url));
      } catch {
        // File may already be removed; do not fail student deletion
      }
    }
  }
}

export async function checkIsAdminUser(uid: string, email: string | null, emailVerified: boolean): Promise<boolean> {
  if (!emailVerified) return false;
  if (email && email.toLowerCase() === INSTITUTE.adminBootstrapEmail.toLowerCase()) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}
