import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  push,
  remove,
  query,
  limitToLast,
  orderByChild,
  onValue,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
import { firebaseConfig } from '../firebase-config.js';

let app = null;
let auth = null;
let db = null;
let storage = null;

export function initFirebase() {
  if (!app) {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getDatabase(app);
    storage = getStorage(app);
  }
  return { app, auth, db, storage };
}

export function ensureAnonymousAuth() {
  initFirebase();
  return new Promise((resolve, reject) => {
    const unsub = onAuthStateChanged(
      auth,
      async (user) => {
        if (user) {
          unsub();
          resolve(user);
        } else {
          try {
            const cred = await signInAnonymously(auth);
            unsub();
            resolve(cred.user);
          } catch (err) {
            unsub();
            reject(err);
          }
        }
      },
      (err) => {
        unsub();
        reject(err);
      }
    );
  });
}

export function getCurrentUid() {
  return auth?.currentUser?.uid || '';
}

/**
 * SHA-256 해시 (HTTPS/localhost는 WebCrypto, 그 외 로컬 테스트용 순수 JS 폴백)
 */
export async function sha256(text) {
  const input = String(text);
  if (window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fallbackSha256(input);
}

function fallbackSha256(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words = [];
  const utf8 = unescape(encodeURIComponent(ascii));
  const bitLen = utf8.length * 8;
  const hash = (fallbackSha256.h = fallbackSha256.h || []);
  const k = (fallbackSha256.k = fallbackSha256.k || []);
  let primeCounter = k.length;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  let padded = utf8 + '\x80';
  while ((padded.length % 64) - 56) padded += '\x00';
  for (let i = 0; i < padded.length; i++) {
    const j = padded.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (bitLen / maxWord) | 0;
  words[words.length] = bitLen;
  const h = hash.slice(0, 8);
  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = h.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = h[0];
      const e = h[4];
      const temp1 =
        h[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & h[5]) ^ (~e & h[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
      h.unshift((temp1 + temp2) | 0);
      h[4] = (h[4] + temp1) | 0;
      h.pop();
    }
    for (let i = 0; i < 8; i++) h[i] = (h[i] + oldHash[i]) | 0;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (h[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export async function makeStudentLoginKey(name, pin) {
  const normalizedName = String(name || '').trim().replace(/\s+/g, '');
  const normalizedPin = String(pin || '').trim();
  return sha256(`stu:${normalizedName}:${normalizedPin}`);
}

export async function makeTeacherPinHash(pin) {
  return sha256(`teacher:${String(pin || '').trim()}`);
}

/* ==========================================================================
   초기 설정 및 인증
   ========================================================================== */

export async function fetchMeta() {
  const snap = await get(ref(db, 'meta'));
  return snap.exists() ? snap.val() : null;
}

export function subscribeMeta(callback) {
  return onValue(ref(db, 'meta'), (snap) => {
    callback(snap.exists() ? snap.val() : null);
  });
}

export function subscribeSettings(callback) {
  return onValue(ref(db, 'settings'), (snap) => {
    callback(snap.exists() ? snap.val() : {});
  });
}

export async function runInitialSetup({ appName, teacherName, teacherPin }) {
  const uid = getCurrentUid();
  const pinHash = await makeTeacherPinHash(teacherPin);

  // 1. 비밀번호 해시 먼저 저장 (초기화 전 1회 허용)
  await set(ref(db, 'teacherSecret'), { pinHash, createdAt: serverTimestamp() });
  // 2. 현재 기기를 관리자로 등록
  await set(ref(db, `admins/${uid}`), { pinHash, updatedAt: serverTimestamp() });
  // 3. 기본 메타 & 설정 저장
  await set(ref(db, 'meta'), {
    initialized: true,
    appName: appName.trim() || '우리 반 톡',
    teacherName: teacherName.trim() || '선생님'
  });
  await set(ref(db, 'settings'), {
    manualLock: false,
    scheduleEnabled: true,
    allowStart: '08:00',
    allowEnd: '21:00',
    lockWeekends: false,
    lockDmAtNight: false,
    profanityEnabled: true,
    customBadWords: {},
    customAllowWords: {}
  });
}

export async function checkExistingTeacherSession() {
  const uid = getCurrentUid();
  if (!uid) return false;
  try {
    // 교사 전용 경로 읽기 테스트로 실제 서버 규칙상 관리자 여부 검증
    const snap = await get(ref(db, `admins/${uid}`));
    if (!snap.exists()) return false;
    await get(ref(db, 'students'));
    return true;
  } catch {
    return false;
  }
}

export async function loginAsTeacher(pin) {
  const uid = getCurrentUid();
  const pinHash = await makeTeacherPinHash(pin);
  try {
    await set(ref(db, `admins/${uid}`), {
      pinHash,
      updatedAt: serverTimestamp()
    });
    // 실제로 교사 권한이 통과되는지 검증
    await get(ref(db, 'students'));
    return true;
  } catch (err) {
    if (err?.code === 'PERMISSION_DENIED' || String(err?.message).includes('PERMISSION_DENIED')) {
      throw new Error('선생님 비밀번호가 올바르지 않습니다.');
    }
    throw err;
  }
}

export async function logoutTeacher() {
  const uid = getCurrentUid();
  if (!uid) return;
  try {
    await remove(ref(db, `admins/${uid}`));
  } catch {
    // 무시
  }
}

export async function checkExistingStudentSession() {
  const uid = getCurrentUid();
  if (!uid) return null;
  try {
    const sessSnap = await get(ref(db, `sessions/${uid}`));
    if (!sessSnap.exists()) return null;
    const session = sessSnap.val();
    if (!session?.studentId) return null;

    const stuSnap = await get(ref(db, `students/${session.studentId}`));
    if (!stuSnap.exists()) return null;
    const stu = stuSnap.val();
    if (stu.boundUid !== uid) {
      return null;
    }
    return {
      studentId: session.studentId,
      name: stu.name || session.name,
      muted: Boolean(stu.muted),
      lastGroupSentAt: stu.lastGroupSentAt || 0
    };
  } catch {
    return null;
  }
}

export async function loginAsStudent(name, pin) {
  const uid = getCurrentUid();
  const loginKey = await makeStudentLoginKey(name, pin);

  // 1. 이름+PIN 해시로 학생 매핑 조회 (전체 목록 노출 없이 1건만 조회)
  const dirSnap = await get(ref(db, `studentDirectory/${loginKey}`));
  if (!dirSnap.exists()) {
    throw new Error('이름 또는 비밀번호(PIN)가 올바르지 않습니다.');
  }

  const { studentId, name: officialName } = dirSnap.val();

  // 2. 세션 기록 (서버 규칙에서 loginKey 검증)
  await set(ref(db, `sessions/${uid}`), {
    studentId,
    loginKey,
    name: officialName,
    updatedAt: serverTimestamp()
  });

  // 3. 1인 1기기 바인딩 시도 (이미 다른 기기가 묶여 있으면 Firebase 서버가 거부!)
  try {
    await set(ref(db, `students/${studentId}/boundUid`), uid);
    await set(ref(db, `students/${studentId}/lastLoginAt`), serverTimestamp());
  } catch (err) {
    // 바인딩 실패 시 세션 정리
    await remove(ref(db, `sessions/${uid}`)).catch(() => {});
    if (err?.code === 'PERMISSION_DENIED' || String(err?.message).includes('PERMISSION_DENIED')) {
      throw new Error('이미 다른 휴대폰에 등록된 계정이에요. 기기를 바꿨다면 선생님께 기기 잠금 해제를 요청해 주세요.');
    }
    throw err;
  }

  const stuSnap = await get(ref(db, `students/${studentId}`));
  const stu = stuSnap.val() || {};
  return {
    studentId,
    name: officialName,
    muted: Boolean(stu.muted),
    lastGroupSentAt: stu.lastGroupSentAt || 0
  };
}

export async function logoutStudent() {
  const uid = getCurrentUid();
  if (!uid) return;
  // 학생 로그아웃 시 세션만 제거 (boundUid는 유지해 다른 친구가 함부로 못 들어오게 보호!)
  try {
    await remove(ref(db, `sessions/${uid}`));
  } catch {
    // 무시
  }
}

export function subscribeMyStudentProfile(studentId, callback) {
  return onValue(ref(db, `students/${studentId}`), (snap) => {
    callback(snap.exists() ? snap.val() : null);
  });
}

/* ==========================================================================
   전체 대화방
   ========================================================================== */

export function subscribeGroupMessages(limitCount, callback) {
  const q = query(ref(db, 'groupMessages'), orderByChild('createdAt'), limitToLast(limitCount));
  return onValue(q, (snap) => {
    const list = [];
    snap.forEach((child) => {
      list.push({ id: child.key, ...child.val() });
    });
    callback(list);
  });
}

export async function sendGroupMessage({ senderId, senderName, senderRole, text, stickerId, replyTo }) {
  const payload = {
    senderId,
    senderName,
    senderRole,
    text: text || '',
    stickerId: stickerId || '',
    replyTo: replyTo || null,
    createdAt: serverTimestamp()
  };

  if (senderRole === 'student') {
    const newMsgRef = push(ref(db, 'groupMessages'));
    await set(newMsgRef, payload);
    // 10초 쿨타임 서버 타임스탬프 갱신
    await set(ref(db, `students/${senderId}/lastGroupSentAt`), serverTimestamp());
  } else {
    const newMsgRef = push(ref(db, 'groupMessages'));
    await set(newMsgRef, payload);
  }
}

export async function deleteGroupMessage(msgId) {
  await remove(ref(db, `groupMessages/${msgId}`));
}

/* ==========================================================================
   1:1 대화방 (학생 ↔ 선생님)
   ========================================================================== */

export function subscribeDmInbox(callback) {
  return onValue(ref(db, 'dmMeta'), (snap) => {
    callback(snap.exists() ? snap.val() : {});
  });
}

export function subscribeSingleDmMeta(studentId, callback) {
  return onValue(ref(db, `dmMeta/${studentId}`), (snap) => {
    callback(snap.exists() ? snap.val() : null);
  });
}

export function subscribeDmMessages(studentId, limitCount, callback) {
  const q = query(ref(db, `dm/${studentId}/messages`), orderByChild('createdAt'), limitToLast(limitCount));
  return onValue(q, (snap) => {
    const list = [];
    snap.forEach((child) => {
      list.push({ id: child.key, ...child.val() });
    });
    callback(list);
  });
}

export async function sendDmMessage({ studentId, studentName, senderId, senderName, senderRole, text, stickerId, replyTo }) {
  const payload = {
    senderId,
    senderName,
    senderRole,
    text: text || '',
    stickerId: stickerId || '',
    replyTo: replyTo || null,
    createdAt: serverTimestamp()
  };

  const newMsgRef = push(ref(db, `dm/${studentId}/messages`));
  await set(newMsgRef, payload);

  const preview = stickerId ? '(이모티콘)' : (text || '').slice(0, 60);
  await update(ref(db, `dmMeta/${studentId}`), {
    studentName,
    lastText: preview,
    lastAt: serverTimestamp(),
    lastSenderRole: senderRole,
    unreadForTeacher: senderRole === 'student',
    unreadForStudent: senderRole === 'teacher'
  });
}

export async function markDmRead(studentId, role) {
  const field = role === 'teacher' ? 'unreadForTeacher' : 'unreadForStudent';
  try {
    await set(ref(db, `dmMeta/${studentId}/${field}`), false);
  } catch {
    // 메타가 아직 없을 때 무시
  }
}

export async function deleteDmMessage(studentId, msgId) {
  await remove(ref(db, `dm/${studentId}/messages/${msgId}`));
}

/* ==========================================================================
   공지방 (댓글 없음, 확인 취소 불가, 사진/PDF/링크 첨부)
   ========================================================================== */

export function subscribeNotices(callback) {
  const q = query(ref(db, 'notices'), orderByChild('createdAt'), limitToLast(60));
  return onValue(q, (snap) => {
    const list = [];
    snap.forEach((child) => {
      list.push({ id: child.key, ...child.val() });
    });
    // 고정 공지 우선 + 최신순 정렬
    list.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    callback(list);
  });
}

export function subscribeAllNoticeChecks(callback) {
  return onValue(ref(db, 'noticeChecks'), (snap) => {
    callback(snap.exists() ? snap.val() : {});
  });
}

export function subscribeStudentNoticeCheck(noticeId, studentId, callback) {
  return onValue(ref(db, `noticeChecks/${noticeId}/${studentId}`), (snap) => {
    callback(snap.exists() ? snap.val() : null);
  });
}

export async function confirmNoticeRead(noticeId, studentId, studentName) {
  await set(ref(db, `noticeChecks/${noticeId}/${studentId}`), {
    name: studentName,
    checkedAt: serverTimestamp()
  });
}

export async function publishNotice({ title, content, pinned, imageFiles, pdfFiles, links, authorName, onProgress }) {
  const newNoticeRef = push(ref(db, 'notices'));
  const noticeId = newNoticeRef.key;

  const images = [];
  const pdfs = [];

  // 1. 사진 압축 후 Firebase Storage 업로드
  for (let i = 0; i < imageFiles.length; i++) {
    if (onProgress) onProgress(`사진 올리는 중 (${i + 1}/${imageFiles.length})...`);
    const compressedBlob = await compressImage(imageFiles[i], 1400, 0.82);
    const filePath = `notices/${noticeId}/img_${Date.now()}_${i}.jpg`;
    const sRef = storageRef(storage, filePath);
    await uploadBytes(sRef, compressedBlob, { contentType: 'image/jpeg' });
    const url = await getDownloadURL(sRef);
    images.push({ url, name: imageFiles[i].name || `photo_${i + 1}.jpg` });
  }

  // 2. PDF Firebase Storage 업로드
  for (let i = 0; i < pdfFiles.length; i++) {
    if (onProgress) onProgress(`PDF 올리는 중 (${i + 1}/${pdfFiles.length})...`);
    const file = pdfFiles[i];
    const safeName = file.name.replace(/[^a-zA-Z0-9가-힣._-]/g, '_');
    const filePath = `notices/${noticeId}/pdf_${Date.now()}_${i}_${safeName}`;
    const sRef = storageRef(storage, filePath);
    await uploadBytes(sRef, file, { contentType: 'application/pdf' });
    const url = await getDownloadURL(sRef);
    pdfs.push({ url, name: file.name, size: file.size });
  }

  if (onProgress) onProgress('공지 등록 중...');
  await set(newNoticeRef, {
    title: title.trim(),
    content: content.trim(),
    pinned: Boolean(pinned),
    images,
    pdfs,
    links: links || [],
    authorName: authorName || '선생님',
    createdAt: serverTimestamp()
  });
}

export async function toggleNoticePin(noticeId, nextPinned) {
  await set(ref(db, `notices/${noticeId}/pinned`), Boolean(nextPinned));
}

export async function deleteNotice(noticeId) {
  await remove(ref(db, `notices/${noticeId}`));
  await remove(ref(db, `noticeChecks/${noticeId}`)).catch(() => {});
}

/* ==========================================================================
   커스텀 이모티콘 (스티커)
   ========================================================================== */

export function subscribeStickers(callback) {
  return onValue(ref(db, 'stickers'), (snap) => {
    const map = {};
    const list = [];
    snap.forEach((child) => {
      const item = { id: child.key, ...child.val() };
      map[child.key] = item;
      list.push(item);
    });
    list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    callback(list, map);
  });
}

export async function addSticker({ label, dataUrl }) {
  const newRef = push(ref(db, 'stickers'));
  await set(newRef, {
    label: label.trim() || '이모티콘',
    dataUrl,
    createdAt: serverTimestamp()
  });
}

export async function deleteSticker(stickerId) {
  await remove(ref(db, `stickers/${stickerId}`));
}

/* ==========================================================================
   교사 관리 기능 (학생 발급·기기 잠금 해제·PIN 변경·설정·금칙어·로그)
   ========================================================================== */

export function subscribeAllStudents(callback) {
  return onValue(ref(db, 'students'), (snap) => {
    const list = [];
    snap.forEach((child) => {
      list.push({ id: child.key, ...child.val() });
    });
    list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
    callback(list);
  });
}

export async function createStudent(name, pin) {
  const cleanName = name.trim();
  const cleanPin = (pin || generateRandomPin()).trim();
  const loginKey = await makeStudentLoginKey(cleanName, cleanPin);

  // 중복 loginKey 확인
  const dup = await get(ref(db, `studentDirectory/${loginKey}`));
  if (dup.exists()) {
    throw new Error(`'${cleanName}' 학생과 같은 이름·PIN 조합이 이미 있어요.`);
  }

  const newStuRef = push(ref(db, 'students'));
  const studentId = newStuRef.key;

  await set(newStuRef, {
    name: cleanName,
    pin: cleanPin,
    loginKey,
    boundUid: '',
    muted: false,
    lastGroupSentAt: 0,
    lastLoginAt: 0,
    createdAt: serverTimestamp()
  });

  await set(ref(db, `studentDirectory/${loginKey}`), {
    studentId,
    name: cleanName
  });

  return { studentId, name: cleanName, pin: cleanPin };
}

export async function resetStudentDevice(studentId) {
  await set(ref(db, `students/${studentId}/boundUid`), '');
}

export async function changeStudentPin(student, newPin) {
  const cleanPin = newPin.trim();
  const newLoginKey = await makeStudentLoginKey(student.name, cleanPin);

  if (student.loginKey && student.loginKey !== newLoginKey) {
    await remove(ref(db, `studentDirectory/${student.loginKey}`)).catch(() => {});
  }

  await set(ref(db, `studentDirectory/${newLoginKey}`), {
    studentId: student.id,
    name: student.name
  });

  // PIN 변경 시 기존 기기 연결도 자동 해제 → 즉시 강제 로그아웃
  await update(ref(db, `students/${student.id}`), {
    pin: cleanPin,
    loginKey: newLoginKey,
    boundUid: ''
  });
}

export async function setStudentMuted(studentId, muted) {
  await set(ref(db, `students/${studentId}/muted`), Boolean(muted));
}

export async function deleteStudentAccount(student) {
  if (student.loginKey) {
    await remove(ref(db, `studentDirectory/${student.loginKey}`)).catch(() => {});
  }
  await remove(ref(db, `students/${student.id}`));
}

export async function updateSettingsAndMeta({ settingsPatch, metaPatch }) {
  if (settingsPatch) {
    await update(ref(db, 'settings'), settingsPatch);
  }
  if (metaPatch) {
    await update(ref(db, 'meta'), metaPatch);
  }
}

export async function changeTeacherPassword(newPin) {
  const uid = getCurrentUid();
  const newHash = await makeTeacherPinHash(newPin);
  await set(ref(db, 'teacherSecret/pinHash'), newHash);
  await set(ref(db, `admins/${uid}`), {
    pinHash: newHash,
    updatedAt: serverTimestamp()
  });
}

export async function addFilterLog({ studentId, studentName, room, matchedWord, snippet }) {
  try {
    const logRef = push(ref(db, 'filterLogs'));
    await set(logRef, {
      studentId,
      studentName,
      room,
      matchedWord,
      snippet: String(snippet || '').slice(0, 80),
      createdAt: serverTimestamp()
    });
  } catch {
    // 로그 기록 실패해도 본 흐름 방해 안 함
  }
}

export function subscribeFilterLogs(callback) {
  const q = query(ref(db, 'filterLogs'), orderByChild('createdAt'), limitToLast(40));
  return onValue(q, (snap) => {
    const list = [];
    snap.forEach((child) => {
      list.push({ id: child.key, ...child.val() });
    });
    list.reverse();
    callback(list);
  });
}

export async function clearFilterLogs() {
  await remove(ref(db, 'filterLogs'));
}

export function generateRandomPin() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/* ==========================================================================
   브라우저 이미지 압축 유틸 (공지 사진 + 커스텀 스티커용)
   ========================================================================== */

export function compressImage(file, maxDimension = 1400, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('이미지 압축에 실패했습니다.'));
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('이미지 파일을 읽을 수 없습니다.'));
    };
    img.src = objectUrl;
  });
}

export function compressStickerToDataUrl(file, size = 160) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, size, size);
      const ratio = Math.min(size / img.width, size / img.height);
      const drawW = Math.round(img.width * ratio);
      const drawH = Math.round(img.height * ratio);
      const dx = Math.round((size - drawW) / 2);
      const dy = Math.round((size - drawH) / 2);
      ctx.drawImage(img, dx, dy, drawW, drawH);
      // 투명 배경 유지 가능한 WebP 우선, 미지원 시 PNG 폴백
      let dataUrl = canvas.toDataURL('image/webp', 0.8);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/png');
      }
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('이모티콘 이미지를 읽을 수 없습니다.'));
    };
    img.src = objectUrl;
  });
}
