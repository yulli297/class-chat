import { isFirebaseConfigured } from '../firebase-config.js';
import { checkProfanity } from './profanity.js';
import { launchDemoMode } from './demo.js';
import {
  ensureAnonymousAuth,
  getCurrentUid,
  fetchMeta,
  subscribeMeta,
  subscribeSettings,
  runInitialSetup,
  checkExistingTeacherSession,
  loginAsTeacher,
  logoutTeacher,
  checkExistingStudentSession,
  loginAsStudent,
  logoutStudent,
  subscribeMyStudentProfile,
  subscribeGroupMessages,
  sendGroupMessage,
  deleteGroupMessage,
  clearGroupMessages,
  subscribeDmInbox,
  subscribeSingleDmMeta,
  subscribeDmMessages,
  sendDmMessage,
  markDmRead,
  deleteDmMessage,
  clearStudentDmMessages,
  clearAllDmMessages,
  subscribeNotices,
  subscribeAllNoticeChecks,
  subscribeStudentNoticeCheck,
  confirmNoticeRead,
  publishNotice,
  toggleNoticePin,
  deleteNotice,
  subscribeStickers,
  addSticker,
  addStickerSet,
  deleteSticker,
  deleteStickerSet,
  subscribeAllStudents,
  createStudent,
  resetStudentDevice,
  changeStudentPin,
  setStudentMuted,
  deleteStudentAccount,
  updateSettingsAndMeta,
  changeTeacherPassword,
  addFilterLog,
  subscribeFilterLogs,
  clearFilterLogs,
  generateRandomPin,
  compressStickerToDataUrl,
  sliceStickerSheetToDataUrls
} from './firebase-service.js';

/* ==========================================================================
   전역 상태
   ========================================================================== */
const state = {
  role: null, // 'teacher' | 'student'
  user: null, // { id, name, muted, lastGroupSentAt }
  meta: { appName: '우리 반 톡', teacherName: '선생님' },
  settings: {
    manualLock: false,
    scheduleEnabled: true,
    allowStart: '08:00',
    allowEnd: '21:00',
    lockWeekends: false,
    lockDmAtNight: false,
    profanityEnabled: true,
    customBadWords: {},
    customAllowWords: {}
  },
  activeTab: 'group', // 'group' | 'notices' | 'dm'
  // 전체 대화방
  groupLimit: 40,
  groupMessages: [],
  groupReply: null,
  groupCooldownUntil: 0,
  // 1:1 대화방
  dmLimit: 40,
  dmInboxMeta: {},
  dmActiveStudentId: null, // 교사가 연 학생 ID, 학생은 본인 ID
  dmActiveStudentName: '',
  dmMessages: [],
  dmReply: null,
  // 공지방
  notices: [],
  allNoticeChecks: {}, // 교사용 { noticeId: { studentId: { name, checkedAt } } }
  myNoticeChecks: {},  // 학생용 { noticeId: { name, checkedAt } }
  noticeCheckUnsubs: {},
  // 공지 작성 임시 첨부
  draftNoticeImages: [],
  draftNoticePdfs: [],
  draftNoticeLinks: [],
  // 스티커
  stickers: [],
  stickersMap: {},
  activeStickerSetId: null,
  pendingStickerDataUrl: '',
  pendingSheetFile: null,
  pendingSheetCells: [],
  // 교사 전용 데이터
  students: [],
  filterLogs: [],
  // 구독 해제 모음
  unsubs: [],
  groupUnsub: null,
  dmUnsub: null,
  dmSearchQuery: '',
  loginMode: 'student', // 'student' | 'teacher'
  cooldownTimer: null,
  scheduleTimer: null
};

const COOLDOWN_MS = 10000; // 전체 대화방 10초 제한
const LOGIN_FAIL_STORAGE_KEY = 'cc_login_fail_v1';

const AVATAR_COLORS = [
  ['#e0f2fe', '#0369a1'],
  ['#dcfce7', '#15803d'],
  ['#fef3c7', '#b45309'],
  ['#fce7f3', '#be185d'],
  ['#ede9fe', '#6d28d9'],
  ['#ffedd5', '#c2410c'],
  ['#f1f5f9', '#334155'],
  ['#ccfbf1', '#0f766e']
];

const $ = (id) => document.getElementById(id);

/* ==========================================================================
   초기화
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {
  registerServiceWorker();
  setupViewportResize();
  bindStaticEvents();
  bootstrap();
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function setupViewportResize() {
  const shell = $('app-root');
  if (!window.visualViewport || !shell) return;
  const syncHeight = () => {
    shell.style.height = `${window.visualViewport.height}px`;
    window.scrollTo(0, 0);
  };
  window.visualViewport.addEventListener('resize', syncHeight);
  syncHeight();
}

async function bootstrap() {
  showView('view-loading');

  const params = new URLSearchParams(location.search);
  if (params.get('demo') === '1') {
    launchDemoMode();
    return;
  }

  if (!isFirebaseConfigured()) {
    showView('view-setup-guide');
    return;
  }

  try {
    await ensureAnonymousAuth();
    const meta = await fetchMeta();
    if (!meta || !meta.initialized) {
      showView('view-initial-setup');
      return;
    }

    state.meta = meta;
    updateAppTitleUI();

    // 기존 로그인 세션 자동 복구
    const isTeacher = await checkExistingTeacherSession();
    if (isTeacher) {
      await enterAppAsTeacher();
      return;
    }

    const stuSession = await checkExistingStudentSession();
    if (stuSession) {
      await enterAppAsStudent(stuSession);
      return;
    }

    showView('view-login');
  } catch (err) {
    console.error(err);
    showView('view-setup-guide');
    showToast('Firebase 연결을 확인해 주세요. (익명 로그인·규칙 확인)');
  }
}

function showView(viewId) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  $(viewId)?.classList.add('active');
}

function updateAppTitleUI() {
  const title = state.meta?.appName || '우리 반 톡';
  document.title = title;
  if ($('login-app-title')) $('login-app-title').textContent = title;
  updateHeaderForCurrentContext();
}

/* ==========================================================================
   정적 이벤트 바인딩
   ========================================================================== */
function bindStaticEvents() {
  // 예시 화면 미리보기 버튼
  $('btn-open-demo')?.addEventListener('click', () => launchDemoMode());

  // 최초 설정 폼
  $('form-initial-setup').addEventListener('submit', handleInitialSetup);

  // 로그인 화면
  $('form-student-login').addEventListener('submit', handleStudentLogin);
  $('form-teacher-login').addEventListener('submit', handleTeacherLogin);
  $('btn-toggle-login-mode').addEventListener('click', toggleLoginMode);

  // 앱바
  $('btn-logout').addEventListener('click', handleLogout);
  $('btn-open-admin').addEventListener('click', openAdminModal);
  $('btn-dm-back').addEventListener('click', exitTeacherDmRoom);

  // 상단 3탭
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 전체 대화방 입력/답장/스티커/더보기
  setupComposer('group');
  $('btn-group-load-more').addEventListener('click', () => {
    state.groupLimit += 40;
    subscribeGroupStream();
  });

  // 1:1 대화방 입력/답장/스티커/더보기/검색
  setupComposer('dm');
  $('btn-dm-load-more').addEventListener('click', () => {
    state.dmLimit += 40;
    if (state.dmActiveStudentId) subscribeDmStream(state.dmActiveStudentId);
  });
  $('input-dm-search').addEventListener('input', (e) => {
    state.dmSearchQuery = e.target.value.trim().toLowerCase();
    renderDmInbox();
  });

  // 공지방
  $('btn-open-notice-compose').addEventListener('click', openNoticeComposeModal);
  $('btn-notice-publish').addEventListener('click', handlePublishNotice);
  $('notice-image-input').addEventListener('change', handleNoticeImagePick);
  $('notice-pdf-input').addEventListener('change', handleNoticePdfPick);
  $('btn-add-notice-link').addEventListener('click', handleAddNoticeLink);

  // 관리 모달 서브탭
  document.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.admin-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`admin-tab-${btn.dataset.subtab}`)?.classList.add('active');
    });
  });

  // 관리 모달 액션
  $('btn-add-student').addEventListener('click', handleAddSingleStudent);
  $('btn-bulk-add-students').addEventListener('click', handleBulkAddStudents);
  $('btn-copy-student-pins').addEventListener('click', handleCopyStudentPins);
  $('btn-save-settings').addEventListener('click', handleSaveSettings);
  $('btn-change-teacher-pin').addEventListener('click', handleChangeTeacherPin);
  $('set-manual-lock').addEventListener('change', () => quickSaveToggle('manualLock', $('set-manual-lock').checked));
  $('set-schedule-enabled').addEventListener('change', () => quickSaveToggle('scheduleEnabled', $('set-schedule-enabled').checked));
  $('set-lock-weekends').addEventListener('change', () => quickSaveToggle('lockWeekends', $('set-lock-weekends').checked));
  $('set-lock-dm-night').addEventListener('change', () => quickSaveToggle('lockDmAtNight', $('set-lock-dm-night').checked));
  $('set-profanity-enabled').addEventListener('change', () => quickSaveToggle('profanityEnabled', $('set-profanity-enabled').checked));
  $('btn-add-badword').addEventListener('click', () => handleAddFilterWord('customBadWords', 'input-custom-badword'));
  $('btn-add-allowword').addEventListener('click', () => handleAddFilterWord('customAllowWords', 'input-custom-allowword'));
  $('btn-clear-filter-logs').addEventListener('click', handleClearFilterLogs);

  // 이모티콘 등록 (4×3 세트 & 개별)
  document.querySelectorAll('[data-sticker-mode]').forEach((btn) => {
    btn.addEventListener('click', () => switchStickerUploadMode(btn.dataset.stickerMode));
  });
  $('input-sticker-sheet-file').addEventListener('change', handlePickStickerSheet);
  $('opt-sticker-remove-bg').addEventListener('change', reslicePendingStickerSheet);
  $('opt-sticker-inset').addEventListener('input', () => {
    $('opt-sticker-inset-val').textContent = `${$('opt-sticker-inset').value}%`;
  });
  $('opt-sticker-inset').addEventListener('change', reslicePendingStickerSheet);
  $('btn-clear-sticker-sheet').addEventListener('click', clearPendingStickerSheet);
  $('btn-save-sticker-set').addEventListener('click', handleSaveStickerSet);
  $('input-sticker-file').addEventListener('change', handlePickStickerFile);
  $('btn-save-sticker').addEventListener('click', handleSaveSticker);

  // 채팅 기록 초기화 (교사 전용)
  $('btn-reset-group-chat-bar').addEventListener('click', handleResetGroupChat);
  $('btn-admin-reset-group-chat').addEventListener('click', handleResetGroupChat);
  $('btn-reset-dm-chat-bar').addEventListener('click', handleResetCurrentDmChat);
  $('btn-admin-reset-all-dm').addEventListener('click', handleResetAllDmChats);

  // 모달·시트 닫기 공통
  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => closeOverlay(el.dataset.close));
  });
  document.querySelectorAll('.sheet-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // 이미지 라이트박스
  $('btn-close-lightbox').addEventListener('click', () => $('image-lightbox').classList.add('hidden'));
  $('image-lightbox').addEventListener('click', (e) => {
    if (e.target === $('image-lightbox')) $('image-lightbox').classList.add('hidden');
  });
}

function setupComposer(room) {
  const input = $(`input-${room}-msg`);
  const sendBtn = $(`btn-${room}-send`);
  const form = $(`form-${room}-send`);
  const stickerBtn = $(`btn-${room}-sticker`);
  const replyCancel = $(`btn-${room}-reply-cancel`);

  const syncInputUI = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 104)}px`;
    const hasText = input.value.trim().length > 0;
    const cooling = room === 'group' && state.role === 'student' && Date.now() < state.groupCooldownUntil;
    sendBtn.classList.toggle('hidden', !hasText || cooling);
  };

  input.addEventListener('input', syncInputUI);
  input.addEventListener('focus', () => {
    $(`${room}-sticker-drawer`).classList.add('hidden');
    stickerBtn.classList.remove('active');
    setTimeout(() => scrollToBottom(`${room}-messages-wrap`), 180);
  });

  // PC에서는 Enter로 즉시 전송, Ctrl+Enter(또는 Shift+Enter)로 줄바꿈 (모바일은 보내기 터치 유지)
  input.addEventListener('keydown', (e) => {
    const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobileDevice) return;
    if (e.key === 'Enter' && !e.isComposing) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        insertNewlineAtCursor(input);
      } else if (!e.shiftKey) {
        e.preventDefault();
        if (input.value.trim()) form.requestSubmit();
      }
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (room === 'group') handleSendGroupText();
    else handleSendDmText();
  });

  stickerBtn.addEventListener('click', () => {
    const drawer = $(`${room}-sticker-drawer`);
    const willOpen = drawer.classList.contains('hidden');
    drawer.classList.toggle('hidden', !willOpen);
    stickerBtn.classList.toggle('active', willOpen);
    if (willOpen) {
      input.blur();
      renderStickerDrawer(room);
      scrollToBottom(`${room}-messages-wrap`);
    }
  });

  replyCancel.addEventListener('click', () => clearReply(room));
}

function closeOverlay(id) {
  $(id)?.classList.add('hidden');
}

/* ==========================================================================
   초기 설정 & 로그인 / 로그아웃
   ========================================================================== */
async function handleInitialSetup(e) {
  e.preventDefault();
  const appName = $('init-app-name').value.trim();
  const teacherName = $('init-teacher-name').value.trim();
  const pin = $('init-teacher-pin').value.trim();
  const confirmPin = $('init-teacher-pin-confirm').value.trim();
  const errEl = $('init-error');

  errEl.classList.add('hidden');
  if (pin.length < 6) {
    showFormError(errEl, '선생님 비밀번호는 6자리 이상으로 설정해 주세요.');
    return;
  }
  if (pin !== confirmPin) {
    showFormError(errEl, '비밀번호 확인이 일치하지 않습니다.');
    return;
  }

  const btn = $('btn-init-submit');
  btn.disabled = true;
  btn.textContent = '설정 저장 중...';

  try {
    await runInitialSetup({ appName, teacherName, teacherPin: pin });
    state.meta = { initialized: true, appName: appName || '우리 반 톡', teacherName: teacherName || '선생님' };
    showToast('초기 설정이 완료되었어요.');
    await enterAppAsTeacher();
  } catch (err) {
    console.error(err);
    showFormError(errEl, '설정에 실패했습니다. Firebase 보안 규칙을 확인해 주세요.');
  } finally {
    btn.disabled = false;
    btn.textContent = '설정 완료하고 시작하기';
  }
}

function toggleLoginMode() {
  state.loginMode = state.loginMode === 'student' ? 'teacher' : 'student';
  const isTeacher = state.loginMode === 'teacher';
  $('form-student-login').classList.toggle('hidden', isTeacher);
  $('form-teacher-login').classList.toggle('hidden', !isTeacher);
  $('btn-toggle-login-mode').textContent = isTeacher ? '학생 로그인으로 돌아가기' : '선생님 로그인';
  $('login-subtitle').textContent = isTeacher
    ? '선생님 비밀번호를 입력해 관리 모드로 입장하세요.'
    : '선생님이 알려준 이름과 비밀번호를 입력해 주세요.';
  $('student-login-error').classList.add('hidden');
  $('teacher-login-error').classList.add('hidden');
}

function checkLoginRateLimit() {
  try {
    const raw = localStorage.getItem(LOGIN_FAIL_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.lockedUntil && Date.now() < data.lockedUntil) {
      const remainSec = Math.ceil((data.lockedUntil - Date.now()) / 1000);
      return `비밀번호를 5회 틀려 잠시 잠겼어요. ${remainSec}초 후 다시 시도해 주세요.`;
    }
  } catch {
    // 무시
  }
  return null;
}

function recordLoginFail() {
  try {
    const raw = localStorage.getItem(LOGIN_FAIL_STORAGE_KEY);
    const data = raw ? JSON.parse(raw) : { count: 0, lockedUntil: 0 };
    const nextCount = (data.count || 0) + 1;
    if (nextCount >= 5) {
      localStorage.setItem(LOGIN_FAIL_STORAGE_KEY, JSON.stringify({ count: 0, lockedUntil: Date.now() + 180000 }));
      return '비밀번호를 5회 연속 틀려 3분간 로그인이 제한됩니다.';
    }
    localStorage.setItem(LOGIN_FAIL_STORAGE_KEY, JSON.stringify({ count: nextCount, lockedUntil: 0 }));
    return `이름 또는 비밀번호가 올바르지 않아요. (${nextCount}/5)`;
  } catch {
    return '이름 또는 비밀번호가 올바르지 않아요.';
  }
}

function clearLoginFail() {
  localStorage.removeItem(LOGIN_FAIL_STORAGE_KEY);
}

async function handleStudentLogin(e) {
  e.preventDefault();
  const errEl = $('student-login-error');
  errEl.classList.add('hidden');

  const lockMsg = checkLoginRateLimit();
  if (lockMsg) {
    showFormError(errEl, lockMsg);
    return;
  }

  const name = $('login-student-name').value.trim();
  const pin = $('login-student-pin').value.trim();
  if (!name || !pin) {
    showFormError(errEl, '이름과 비밀번호를 모두 입력해 주세요.');
    return;
  }

  const btn = $('btn-student-login');
  btn.disabled = true;
  btn.textContent = '확인 중...';

  try {
    const session = await loginAsStudent(name, pin);
    clearLoginFail();
    $('login-student-pin').value = '';
    await enterAppAsStudent(session);
  } catch (err) {
    const msg = err?.message || '로그인에 실패했습니다.';
    if (msg.includes('올바르지 않습니다')) {
      showFormError(errEl, recordLoginFail());
    } else {
      showFormError(errEl, msg);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = '입장하기';
  }
}

async function handleTeacherLogin(e) {
  e.preventDefault();
  const errEl = $('teacher-login-error');
  errEl.classList.add('hidden');

  const lockMsg = checkLoginRateLimit();
  if (lockMsg) {
    showFormError(errEl, lockMsg);
    return;
  }

  const pin = $('login-teacher-pin').value.trim();
  if (!pin) return;

  const btn = $('btn-teacher-login');
  btn.disabled = true;
  btn.textContent = '확인 중...';

  try {
    await loginAsTeacher(pin);
    clearLoginFail();
    $('login-teacher-pin').value = '';
    await enterAppAsTeacher();
  } catch (err) {
    showFormError(errEl, recordLoginFail());
  } finally {
    btn.disabled = false;
    btn.textContent = '선생님으로 입장';
  }
}

async function handleLogout() {
  const confirmMsg =
    state.role === 'student'
      ? '로그아웃할까요? (이 휴대폰 연결은 유지되어 다른 친구는 접속할 수 없어요.)'
      : '선생님 계정에서 로그아웃할까요?';
  if (!confirm(confirmMsg)) return;

  cleanupAllSubscriptions();
  if (state.role === 'teacher') {
    await logoutTeacher();
  } else {
    await logoutStudent();
  }

  state.role = null;
  state.user = null;
  state.dmActiveStudentId = null;
  showView('view-login');
}

function showFormError(el, msg) {
  el.textContent = msg;
  el.classList.remove('hidden');
}

/* ==========================================================================
   메인 앱 진입 (선생님 / 학생)
   ========================================================================== */
async function enterAppAsTeacher() {
  cleanupAllSubscriptions();
  state.role = 'teacher';
  state.groupCooldownUntil = 0;
  $('group-cooldown-badge').classList.add('hidden');
  state.user = {
    id: 'teacher',
    name: state.meta?.teacherName || '선생님',
    muted: false,
    lastGroupSentAt: 0
  };
  state.dmActiveStudentId = null;

  $('btn-open-admin').classList.remove('hidden');
  $('group-teacher-bar').classList.remove('hidden');
  $('dm-teacher-bar').classList.remove('hidden');
  $('notices-teacher-bar').classList.remove('hidden');
  $('tab-dm-label').textContent = '1:1 대화';
  $('dm-inbox-view').classList.remove('hidden');
  $('dm-room-view').classList.add('hidden');
  $('input-dm-msg').placeholder = '메시지 보내기...';

  setupCommonSubscriptions();

  // 교사 전용 구독
  state.unsubs.push(
    subscribeAllStudents((list) => {
      state.students = list;
      renderAdminStudents();
      renderDmInbox();
      renderNotices();
    })
  );
  state.unsubs.push(
    subscribeDmInbox((metaMap) => {
      state.dmInboxMeta = metaMap;
      renderDmInbox();
      updateTabBadges();
    })
  );
  state.unsubs.push(
    subscribeAllNoticeChecks((checksMap) => {
      state.allNoticeChecks = checksMap;
      renderNotices();
    })
  );
  state.unsubs.push(
    subscribeFilterLogs((logs) => {
      state.filterLogs = logs;
      renderAdminFilterLogs();
    })
  );

  showView('view-app');
  switchTab('group');
}

async function enterAppAsStudent(session) {
  cleanupAllSubscriptions();
  state.role = 'student';
  state.user = {
    id: session.studentId,
    name: session.name,
    muted: Boolean(session.muted),
    lastGroupSentAt: session.lastGroupSentAt || 0
  };
  state.dmActiveStudentId = session.studentId;
  state.dmActiveStudentName = state.meta?.teacherName || '선생님';

  $('btn-open-admin').classList.add('hidden');
  $('group-teacher-bar').classList.add('hidden');
  $('dm-teacher-bar').classList.add('hidden');
  $('notices-teacher-bar').classList.add('hidden');
  $('tab-dm-label').textContent = '선생님 1:1';
  $('dm-inbox-view').classList.add('hidden');
  $('dm-room-view').classList.remove('hidden');
  $('input-dm-msg').placeholder = '선생님께 메시지 보내기...';

  // 기존 쿨타임 복원
  if (state.user.lastGroupSentAt) {
    const until = state.user.lastGroupSentAt + COOLDOWN_MS;
    if (until > Date.now()) {
      startGroupCooldown(until);
    }
  }

  setupCommonSubscriptions();

  // 본인 계정 실시간 감시 (기기 해제·PIN 변경 시 즉시 자동 로그아웃 + 뮤트 실시간 반영)
  const myUid = getCurrentUid();
  state.unsubs.push(
    subscribeMyStudentProfile(session.studentId, (profile) => {
      if (!profile || profile.boundUid !== myUid) {
        cleanupAllSubscriptions();
        state.role = null;
        state.user = null;
        showView('view-login');
        showToast('계정 연결이 초기화되었어요. 다시 로그인해 주세요.');
        return;
      }
      state.user.name = profile.name || state.user.name;
      state.user.muted = Boolean(profile.muted);
      state.user.lastGroupSentAt = profile.lastGroupSentAt || 0;
      $('header-user-badge').textContent = state.user.name;
      updateLockStatesUI();
    })
  );

  // 본인 1:1 메타 및 메시지 바로 구독
  state.unsubs.push(
    subscribeSingleDmMeta(session.studentId, (meta) => {
      state.dmInboxMeta = meta ? { [session.studentId]: meta } : {};
      updateTabBadges();
      if (state.activeTab === 'dm' && meta?.unreadForStudent) {
        markDmRead(session.studentId, 'student');
      }
    })
  );
  subscribeDmStream(session.studentId);

  showView('view-app');
  switchTab('group');
}

function setupCommonSubscriptions() {
  $('header-user-badge').textContent = state.user.name;

  state.unsubs.push(
    subscribeMeta((meta) => {
      if (!meta) return;
      state.meta = meta;
      if (state.role === 'teacher') {
        state.user.name = meta.teacherName || '선생님';
        $('header-user-badge').textContent = state.user.name;
      }
      updateAppTitleUI();
      syncAdminSettingsForm();
    })
  );

  state.unsubs.push(
    subscribeSettings((settings) => {
      state.settings = { ...state.settings, ...settings };
      updateLockStatesUI();
      syncAdminSettingsForm();
      renderAdminWordChips();
    })
  );

  state.unsubs.push(
    subscribeStickers((list, map) => {
      state.stickers = list;
      state.stickersMap = map;
      renderAdminStickers();
      renderGroupMessages();
      renderDmMessages();
      if (!$('group-sticker-drawer').classList.contains('hidden')) renderStickerDrawer('group');
      if (!$('dm-sticker-drawer').classList.contains('hidden')) renderStickerDrawer('dm');
    })
  );

  state.unsubs.push(
    subscribeNotices((list) => {
      state.notices = list;
      if (state.role === 'student') {
        syncStudentNoticeCheckSubs(list);
      }
      renderNotices();
      updateTabBadges();
    })
  );

  subscribeGroupStream();

  // 15초마다 채팅 이용 시간 잠금 상태 자동 갱신
  clearInterval(state.scheduleTimer);
  state.scheduleTimer = setInterval(updateLockStatesUI, 15000);
}

function cleanupAllSubscriptions() {
  state.unsubs.forEach((fn) => typeof fn === 'function' && fn());
  state.unsubs = [];
  if (state.groupUnsub) { state.groupUnsub(); state.groupUnsub = null; }
  if (state.dmUnsub) { state.dmUnsub(); state.dmUnsub = null; }
  Object.values(state.noticeCheckUnsubs).forEach((fn) => typeof fn === 'function' && fn());
  state.noticeCheckUnsubs = {};
  state.myNoticeChecks = {};
  clearInterval(state.cooldownTimer);
  clearInterval(state.scheduleTimer);
}

/* ==========================================================================
   상단 3개 탭 전환 & 헤더
   ========================================================================== */
function switchTab(tab) {
  state.activeTab = tab;

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${tab}`);
  });

  if (tab === 'group') {
    markSeen('group');
    setTimeout(() => scrollToBottom('group-messages-wrap'), 30);
  } else if (tab === 'notices') {
    markSeen('notices');
  } else if (tab === 'dm') {
    if (state.role === 'student') {
      markDmRead(state.user.id, 'student');
      setTimeout(() => scrollToBottom('dm-messages-wrap'), 30);
    } else if (state.dmActiveStudentId) {
      markDmRead(state.dmActiveStudentId, 'teacher');
      setTimeout(() => scrollToBottom('dm-messages-wrap'), 30);
    }
  }

  updateHeaderForCurrentContext();
  updateTabBadges();
}

function updateHeaderForCurrentContext() {
  const inTeacherDmRoom = state.role === 'teacher' && state.activeTab === 'dm' && Boolean(state.dmActiveStudentId);
  $('btn-dm-back').classList.toggle('hidden', !inTeacherDmRoom);
  $('header-title').textContent = inTeacherDmRoom
    ? `${state.dmActiveStudentName}`
    : state.meta?.appName || '우리 반 톡';
}

function markSeen(key) {
  const latest =
    key === 'group'
      ? state.groupMessages[state.groupMessages.length - 1]?.createdAt || Date.now()
      : state.notices[0]?.createdAt || Date.now();
  localStorage.setItem(`cc_seen_${key}`, String(latest));
}

function updateTabBadges() {
  // 전체 대화방 배지
  const lastGroup = state.groupMessages[state.groupMessages.length - 1];
  const seenGroup = Number(localStorage.getItem('cc_seen_group') || 0);
  const showGroupDot = state.activeTab !== 'group' && lastGroup && (lastGroup.createdAt || 0) > seenGroup;
  $('badge-group').classList.toggle('hidden', !showGroupDot);

  // 공지방 배지
  const latestNoticeTs = state.notices.reduce((max, n) => Math.max(max, n.createdAt || 0), 0);
  const seenNotice = Number(localStorage.getItem('cc_seen_notices') || 0);
  const hasUncheckedNotice =
    state.role === 'student' && state.notices.some((n) => !state.myNoticeChecks[n.id]);
  const showNoticeDot =
    state.activeTab !== 'notices' && (latestNoticeTs > seenNotice || hasUncheckedNotice);
  $('badge-notices').classList.toggle('hidden', !showNoticeDot);

  // 1:1 대화방 배지
  let showDmDot = false;
  if (state.role === 'teacher') {
    showDmDot = Object.values(state.dmInboxMeta || {}).some((m) => m?.unreadForTeacher);
  } else if (state.role === 'student') {
    showDmDot = Boolean(state.dmInboxMeta?.[state.user.id]?.unreadForStudent);
  }
  $('badge-dm').classList.toggle('hidden', !showDmDot);
}

/* ==========================================================================
   채팅 시간 잠금 & 10초 쿨타임
   ========================================================================== */
function getScheduleLockInfo() {
  const s = state.settings;
  if (!s.scheduleEnabled) return { locked: false, reason: '' };

  const now = new Date();
  const day = now.getDay(); // 0=일, 6=토
  if (s.lockWeekends && (day === 0 || day === 6)) {
    return { locked: true, reason: '주말에는 채팅을 이용할 수 없어요.' };
  }

  const startMin = parseHHMM(s.allowStart || '08:00');
  const endMin = parseHHMM(s.allowEnd || '21:00');
  const curMin = now.getHours() * 60 + now.getMinutes();

  let inAllowed = false;
  if (startMin <= endMin) {
    inAllowed = curMin >= startMin && curMin < endMin;
  } else {
    inAllowed = curMin >= startMin || curMin < endMin;
  }

  if (!inAllowed) {
    return {
      locked: true,
      reason: `채팅 이용 시간이 아니에요 (${s.allowStart || '08:00'} ~ ${s.allowEnd || '21:00'})`
    };
  }
  return { locked: false, reason: '' };
}

function parseHHMM(str) {
  const [h, m] = String(str).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function evaluateGroupLock() {
  if (state.role === 'teacher') return { locked: false, reason: '' };
  if (state.user?.muted) {
    return { locked: true, reason: '현재 선생님이 채팅 입력을 잠시 제한했어요.' };
  }
  if (state.settings.manualLock) {
    return { locked: true, reason: '선생님이 잠시 전체 대화방을 잠가두었어요.' };
  }
  return getScheduleLockInfo();
}

function evaluateDmLock() {
  if (state.role === 'teacher') return { locked: false, reason: '' };
  if (!state.settings.lockDmAtNight) return { locked: false, reason: '' };
  const sched = getScheduleLockInfo();
  if (sched.locked) {
    return { locked: true, reason: `1:1 메시지 이용 시간이 아니에요 (${state.settings.allowStart || '08:00'} ~ ${state.settings.allowEnd || '21:00'})` };
  }
  return { locked: false, reason: '' };
}

function updateLockStatesUI() {
  // 전체 대화방 잠금 UI
  const groupLock = evaluateGroupLock();
  $('group-locked-bar').classList.toggle('hidden', !groupLock.locked);
  $('form-group-send').classList.toggle('hidden', groupLock.locked);
  if (groupLock.locked) {
    $('group-locked-text').textContent = groupLock.reason;
    $('group-sticker-drawer').classList.add('hidden');
  }

  // 교사에게는 현재 학생 잠금 상태를 얇은 상단 배너로 안내
  const gBanner = $('group-status-banner');
  if (state.role === 'teacher') {
    const sched = getScheduleLockInfo();
    if (state.settings.manualLock) {
      gBanner.textContent = '현재 학생 전체 대화방이 수동 잠금 상태입니다. (선생님은 작성 가능)';
      gBanner.classList.remove('hidden');
    } else if (sched.locked) {
      gBanner.textContent = `자동 시간 잠금 중 · ${sched.reason}`;
      gBanner.classList.remove('hidden');
    } else {
      gBanner.classList.add('hidden');
    }
  } else {
    gBanner.classList.add('hidden');
  }

  // 1:1 대화방 잠금/야간 안내 UI
  const dmLock = evaluateDmLock();
  $('dm-locked-bar').classList.toggle('hidden', !dmLock.locked);
  $('form-dm-send').classList.toggle('hidden', dmLock.locked);
  if (dmLock.locked) {
    $('dm-locked-text').textContent = dmLock.reason;
    $('dm-sticker-drawer').classList.add('hidden');
  }

  const dmBanner = $('dm-status-banner');
  if (state.role === 'student' && !dmLock.locked && getScheduleLockInfo().locked) {
    dmBanner.textContent = '지금은 휴식 시간이에요. 메시지를 남겨두면 선생님이 다음 등교 시간에 확인해요.';
    dmBanner.classList.remove('hidden');
  } else {
    dmBanner.classList.add('hidden');
  }
}

function startGroupCooldown(untilTimestamp) {
  if (state.role === 'teacher') return;
  state.groupCooldownUntil = untilTimestamp;
  clearInterval(state.cooldownTimer);

  const tick = () => {
    const remainMs = state.groupCooldownUntil - Date.now();
    const badge = $('group-cooldown-badge');
    const sendBtn = $('btn-group-send');
    const input = $('input-group-msg');

    if (remainMs <= 0) {
      clearInterval(state.cooldownTimer);
      state.groupCooldownUntil = 0;
      badge.classList.add('hidden');
      sendBtn.classList.toggle('hidden', input.value.trim().length === 0);
      return;
    }

    const sec = Math.ceil(remainMs / 1000);
    badge.textContent = `${sec}초`;
    badge.classList.remove('hidden');
    sendBtn.classList.add('hidden');
  };

  tick();
  state.cooldownTimer = setInterval(tick, 250);
}

/* ==========================================================================
   전체 대화방 구독 & 전송
   ========================================================================== */
function subscribeGroupStream() {
  if (state.groupUnsub) state.groupUnsub();
  state.groupUnsub = subscribeGroupMessages(state.groupLimit, (list) => {
    const wrap = $('group-messages-wrap');
    const nearBottom = isNearBottom(wrap);
    const prevLen = state.groupMessages.length;

    state.groupMessages = list;
    $('group-load-more-wrap').classList.toggle('hidden', list.length < state.groupLimit);
    renderGroupMessages();

    if (state.activeTab === 'group') {
      markSeen('group');
    }
    updateTabBadges();

    if (prevLen === 0 || nearBottom) {
      scrollToBottom('group-messages-wrap');
    }
  });
}

function renderGroupMessages() {
  renderMessagesInto('group', state.groupMessages, 'group-messages');
}

async function handleSendGroupText() {
  const input = $('input-group-msg');
  const text = input.value.trim();
  if (!text) return;

  const lock = evaluateGroupLock();
  if (lock.locked) {
    showToast(lock.reason);
    return;
  }

  if (state.role === 'student' && Date.now() < state.groupCooldownUntil) {
    const sec = Math.ceil((state.groupCooldownUntil - Date.now()) / 1000);
    showToast(`${sec}초 뒤에 다시 보낼 수 있어요.`);
    return;
  }

  // 욕설·부적절 단어 검사 (학생에게 적용)
  if (state.role === 'student') {
    const check = runProfanityCheck(text);
    if (check.blocked) {
      showToast('부적절한 표현이 포함되어 있어 전송할 수 없어요. 바른 말을 사용해 주세요.');
      addFilterLog({
        studentId: state.user.id,
        studentName: state.user.name,
        room: 'group',
        matchedWord: check.matchedWord,
        snippet: text
      });
      return;
    }
  }

  input.value = '';
  input.style.height = 'auto';
  $('btn-group-send').classList.add('hidden');
  const replyPayload = state.groupReply ? { ...state.groupReply } : null;
  clearReply('group');

  try {
    await sendGroupMessage({
      senderId: state.user.id,
      senderName: state.user.name,
      senderRole: state.role,
      text,
      stickerId: '',
      replyTo: replyPayload
    });
    if (state.role === 'student') {
      startGroupCooldown(Date.now() + COOLDOWN_MS);
    }
    scrollToBottom('group-messages-wrap');
  } catch (err) {
    console.error(err);
    input.value = text;
    showToast('메시지를 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

async function handleSendSticker(room, stickerId) {
  if (room === 'group') {
    const lock = evaluateGroupLock();
    if (lock.locked) { showToast(lock.reason); return; }
    if (state.role === 'student' && Date.now() < state.groupCooldownUntil) {
      const sec = Math.ceil((state.groupCooldownUntil - Date.now()) / 1000);
      showToast(`${sec}초 뒤에 다시 보낼 수 있어요.`);
      return;
    }
  } else {
    const lock = evaluateDmLock();
    if (lock.locked) { showToast(lock.reason); return; }
    if (!state.dmActiveStudentId) return;
  }

  $(`${room}-sticker-drawer`).classList.add('hidden');
  $(`btn-${room}-sticker`).classList.remove('active');
  const replyPayload = room === 'group' ? state.groupReply : state.dmReply;
  clearReply(room);

  try {
    if (room === 'group') {
      await sendGroupMessage({
        senderId: state.user.id,
        senderName: state.user.name,
        senderRole: state.role,
        text: '',
        stickerId,
        replyTo: replyPayload || null
      });
      if (state.role === 'student') startGroupCooldown(Date.now() + COOLDOWN_MS);
      scrollToBottom('group-messages-wrap');
    } else {
      const studentName =
        state.role === 'student' ? state.user.name : state.dmActiveStudentName;
      await sendDmMessage({
        studentId: state.dmActiveStudentId,
        studentName,
        senderId: state.user.id,
        senderName: state.user.name,
        senderRole: state.role,
        text: '',
        stickerId,
        replyTo: replyPayload || null
      });
      scrollToBottom('dm-messages-wrap');
    }
  } catch (err) {
    console.error(err);
    showToast('이모티콘을 보내지 못했어요.');
  }
}

/* ==========================================================================
   1:1 대화방 (교사 인박스 + 대화방)
   ========================================================================== */
function renderDmInbox() {
  if (state.role !== 'teacher') return;
  const container = $('dm-inbox-list');
  const q = state.dmSearchQuery;

  const rows = state.students
    .filter((s) => !q || (s.name || '').toLowerCase().includes(q))
    .map((s) => {
      const meta = state.dmInboxMeta?.[s.id] || null;
      return {
        student: s,
        meta,
        unread: Boolean(meta?.unreadForTeacher),
        lastAt: meta?.lastAt || 0
      };
    })
    .sort((a, b) => {
      if (a.unread !== b.unread) return a.unread ? -1 : 1;
      if (a.lastAt !== b.lastAt) return b.lastAt - a.lastAt;
      return (a.student.name || '').localeCompare(b.student.name || '', 'ko');
    });

  if (rows.length === 0) {
    container.innerHTML = `
      <div class="chat-empty">
        ${state.students.length === 0 ? '우측 상단 톱니바퀴(학급 관리)에서<br>우리 반 학생들을 먼저 등록해 주세요.' : '검색된 학생이 없어요.'}
      </div>
    `;
    return;
  }

  container.innerHTML = rows
    .map(({ student, meta, unread }) => {
      const [bg, fg] = getAvatarColors(student.name);
      const preview = meta?.lastText
        ? `${meta.lastSenderRole === 'teacher' ? '나: ' : ''}${meta.lastText}`
        : '아직 대화가 없어요 · 탭해서 먼저 보내기';
      const timeStr = meta?.lastAt ? formatShortTime(meta.lastAt) : '';

      return `
        <button type="button" class="dm-inbox-row ${unread ? 'unread' : ''}" data-student-id="${escapeHtml(student.id)}">
          <div class="avatar lg" style="background:${bg};color:${fg};">${escapeHtml(getInitials(student.name))}</div>
          <div class="dm-inbox-main">
            <div class="dm-inbox-top">
              <span class="dm-inbox-name">${escapeHtml(student.name)}</span>
              <span class="dm-inbox-time">${escapeHtml(timeStr)}</span>
            </div>
            <div class="dm-inbox-preview">${escapeHtml(preview)}</div>
          </div>
          ${unread ? '<span class="unread-dot" aria-label="안 읽음"></span>' : ''}
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('.dm-inbox-row').forEach((row) => {
    row.addEventListener('click', () => {
      const stu = state.students.find((s) => s.id === row.dataset.studentId);
      if (stu) openTeacherDmRoom(stu);
    });
  });
}

function openTeacherDmRoom(student) {
  state.dmActiveStudentId = student.id;
  state.dmActiveStudentName = student.name;
  state.dmLimit = 40;
  clearReply('dm');

  $('dm-inbox-view').classList.add('hidden');
  $('dm-room-view').classList.remove('hidden');
  $('input-dm-msg').placeholder = `${student.name} 학생에게 보내기...`;

  updateHeaderForCurrentContext();
  markDmRead(student.id, 'teacher');
  subscribeDmStream(student.id);
}

function exitTeacherDmRoom() {
  if (state.dmUnsub) { state.dmUnsub(); state.dmUnsub = null; }
  state.dmActiveStudentId = null;
  state.dmActiveStudentName = '';
  state.dmMessages = [];
  clearReply('dm');

  $('dm-room-view').classList.add('hidden');
  $('dm-inbox-view').classList.remove('hidden');
  $('dm-sticker-drawer').classList.add('hidden');
  updateHeaderForCurrentContext();
}

function subscribeDmStream(studentId) {
  if (state.dmUnsub) state.dmUnsub();
  state.dmUnsub = subscribeDmMessages(studentId, state.dmLimit, (list) => {
    const wrap = $('dm-messages-wrap');
    const nearBottom = isNearBottom(wrap);
    const prevLen = state.dmMessages.length;

    state.dmMessages = list;
    $('dm-load-more-wrap').classList.toggle('hidden', list.length < state.dmLimit);
    renderDmMessages();

    if (state.activeTab === 'dm') {
      markDmRead(studentId, state.role);
    }

    if (prevLen === 0 || nearBottom) {
      scrollToBottom('dm-messages-wrap');
    }
  });
}

function renderDmMessages() {
  renderMessagesInto('dm', state.dmMessages, 'dm-messages');
}

async function handleSendDmText() {
  const input = $('input-dm-msg');
  const text = input.value.trim();
  if (!text || !state.dmActiveStudentId) return;

  const lock = evaluateDmLock();
  if (lock.locked) {
    showToast(lock.reason);
    return;
  }

  // 욕설 검사 (학생)
  if (state.role === 'student') {
    const check = runProfanityCheck(text);
    if (check.blocked) {
      showToast('부적절한 표현이 포함되어 있어 전송할 수 없어요. 바른 말을 사용해 주세요.');
      addFilterLog({
        studentId: state.user.id,
        studentName: state.user.name,
        room: 'dm',
        matchedWord: check.matchedWord,
        snippet: text
      });
      return;
    }
  }

  input.value = '';
  input.style.height = 'auto';
  $('btn-dm-send').classList.add('hidden');
  const replyPayload = state.dmReply ? { ...state.dmReply } : null;
  clearReply('dm');

  const studentName = state.role === 'student' ? state.user.name : state.dmActiveStudentName;

  try {
    await sendDmMessage({
      studentId: state.dmActiveStudentId,
      studentName,
      senderId: state.user.id,
      senderName: state.user.name,
      senderRole: state.role,
      text,
      stickerId: '',
      replyTo: replyPayload
    });
    scrollToBottom('dm-messages-wrap');
  } catch (err) {
    console.error(err);
    input.value = text;
    showToast('메시지를 보내지 못했어요.');
  }
}

/* ==========================================================================
   공통 메시지 렌더링 (인스타그램 DM 스타일 연속 묶음 + 답장 + 액션시트)
   ========================================================================== */
function renderMessagesInto(room, list, containerId) {
  const container = $(containerId);
  if (!list || list.length === 0) {
    container.innerHTML = `
      <div class="chat-empty">
        ${room === 'group' ? '아직 대화가 없어요.<br>우리 반 친구들과 반갑게 인사해 보세요.' : '선생님과 둘만 볼 수 있는 대화방이에요.<br>궁금한 점이나 하고 싶은 말을 편하게 남겨보세요.'}
      </div>
    `;
    return;
  }

  const htmlParts = [];
  let prevDateKey = '';

  for (let i = 0; i < list.length; i++) {
    const msg = list[i];
    const prev = list[i - 1];
    const next = list[i + 1];

    const ts = msg.createdAt || Date.now();
    const dateKey = formatDateKey(ts);
    if (dateKey !== prevDateKey) {
      htmlParts.push(`<div class="date-divider">${escapeHtml(formatDateLabel(ts))}</div>`);
      prevDateKey = dateKey;
    }

    const isMine =
      (state.role === 'teacher' && msg.senderRole === 'teacher') ||
      (state.role === 'student' && msg.senderId === state.user.id);

    const sameAsPrev =
      prev &&
      prev.senderId === msg.senderId &&
      prev.senderRole === msg.senderRole &&
      formatDateKey(prev.createdAt || 0) === dateKey &&
      Math.abs((msg.createdAt || 0) - (prev.createdAt || 0)) < 60000;

    const sameAsNext =
      next &&
      next.senderId === msg.senderId &&
      next.senderRole === msg.senderRole &&
      formatDateKey(next.createdAt || 0) === dateKey &&
      Math.abs((next.createdAt || 0) - (msg.createdAt || 0)) < 60000;

    let groupClass = '';
    if (sameAsPrev && sameAsNext) groupClass = 'group-mid';
    else if (!sameAsPrev && sameAsNext) groupClass = 'group-top';
    else if (sameAsPrev && !sameAsNext) groupClass = 'group-bot';

    const showHeader = !isMine && !sameAsPrev && (room === 'group' || msg.senderRole === 'teacher');
    const showAvatar = !isMine && !sameAsNext;
    const showTime = !sameAsNext;

    let avatarHtml = '';
    if (!isMine) {
      if (showAvatar) {
        if (msg.senderRole === 'teacher') {
          avatarHtml = `<div class="msg-avatar-col"><div class="avatar teacher">선</div></div>`;
        } else {
          const [bg, fg] = getAvatarColors(msg.senderName);
          avatarHtml = `<div class="msg-avatar-col"><div class="avatar" style="background:${bg};color:${fg};">${escapeHtml(getInitials(msg.senderName))}</div></div>`;
        }
      } else {
        avatarHtml = `<div class="msg-avatar-col"></div>`;
      }
    }

    const replyHtml = msg.replyTo
      ? `
        <div class="msg-reply-quote">
          <span class="msg-reply-who">${escapeHtml(msg.replyTo.senderName || '')}에게 답장</span>
          <span class="msg-reply-text">${escapeHtml(msg.replyTo.preview || '')}</span>
        </div>
      `
      : '';

    let contentHtml = '';
    if (msg.stickerId) {
      const sticker = state.stickersMap[msg.stickerId];
      if (sticker?.dataUrl) {
        contentHtml = `<img class="msg-sticker" src="${sticker.dataUrl}" alt="${escapeHtml(sticker.label || '이모티콘')}">`;
      } else {
        contentHtml = `<div class="msg-bubble">(삭제된 이모티콘)</div>`;
      }
    } else {
      contentHtml = `<div class="msg-bubble">${escapeHtml(msg.text || '')}</div>`;
    }

    const rowClasses = [
      'msg-row',
      isMine ? 'mine' : 'other',
      msg.senderRole === 'teacher' ? 'is-teacher' : '',
      sameAsPrev ? 'grouped' : '',
      groupClass
    ]
      .filter(Boolean)
      .join(' ');

    htmlParts.push(`
      <div class="${rowClasses}" data-room="${room}" data-msg-id="${escapeHtml(msg.id)}">
        ${avatarHtml}
        <div class="msg-col">
          ${
            showHeader
              ? `<div class="msg-sender">${escapeHtml(msg.senderName || '')}${
                  msg.senderRole === 'teacher' ? '<span class="teacher-tag">선생님</span>' : ''
                }</div>`
              : ''
          }
          ${replyHtml}
          <div class="msg-bubble-line">
            ${contentHtml}
            ${showTime ? `<span class="msg-time">${escapeHtml(formatTimeHM(ts))}</span>` : ''}
          </div>
        </div>
      </div>
    `);
  }

  container.innerHTML = htmlParts.join('');

  // 말풍선/스티커 탭 시 액션 시트 열기
  container.querySelectorAll('.msg-bubble, .msg-sticker').forEach((el) => {
    el.addEventListener('click', () => {
      const row = el.closest('.msg-row');
      if (!row) return;
      const msgList = room === 'group' ? state.groupMessages : state.dmMessages;
      const msg = msgList.find((m) => m.id === row.dataset.msgId);
      if (msg) openMessageActionSheet(room, msg);
    });
  });
}

function openMessageActionSheet(room, msg) {
  const previewText = msg.stickerId
    ? `이모티콘 · ${state.stickersMap[msg.stickerId]?.label || '우리 반 이모티콘'}`
    : msg.text || '';

  $('msg-action-preview').textContent = `${msg.senderName}: ${previewText}`;
  const actionsWrap = $('msg-action-buttons');
  actionsWrap.innerHTML = '';

  const addAction = (label, onClick, isDanger = false) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sheet-action-btn ${isDanger ? 'danger' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      $('msg-action-sheet').classList.add('hidden');
      onClick();
    });
    actionsWrap.appendChild(btn);
  };

  addAction('답장하기', () => setReply(room, msg));

  if (msg.text) {
    addAction('메시지 복사', async () => {
      await copyText(msg.text);
      showToast('메시지를 복사했어요.');
    });
  }

  // 삭제는 선생님만 가능 (학생 삭제 불가!)
  if (state.role === 'teacher') {
    addAction(
      '메시지 삭제 (선생님 전용)',
      async () => {
        if (!confirm('이 메시지를 삭제할까요?')) return;
        try {
          if (room === 'group') await deleteGroupMessage(msg.id);
          else if (state.dmActiveStudentId) await deleteDmMessage(state.dmActiveStudentId, msg.id);
          showToast('메시지를 삭제했어요.');
        } catch {
          showToast('삭제에 실패했어요.');
        }
      },
      true
    );

    if (room === 'group' && msg.senderRole === 'student') {
      const stu = state.students.find((s) => s.id === msg.senderId);
      if (stu) {
        const nextMuted = !stu.muted;
        addAction(
          nextMuted ? `${stu.name} 학생 채팅 제한하기` : `${stu.name} 학생 채팅 제한 풀기`,
          async () => {
            await setStudentMuted(stu.id, nextMuted);
            showToast(nextMuted ? `${stu.name} 학생의 채팅을 제한했어요.` : `${stu.name} 학생의 채팅 제한을 풀었어요.`);
          },
          nextMuted
        );
      }
    }
  }

  $('msg-action-sheet').classList.remove('hidden');
}

function setReply(room, msg) {
  const preview = msg.stickerId ? '(이모티콘)' : (msg.text || '').slice(0, 60);
  const payload = { id: msg.id, senderName: msg.senderName, preview };
  if (room === 'group') state.groupReply = payload;
  else state.dmReply = payload;

  $(`${room}-reply-target`).textContent = `${msg.senderName}에게 답장`;
  $(`${room}-reply-preview`).textContent = preview;
  $(`${room}-reply-bar`).classList.remove('hidden');
  $(`input-${room}-msg`).focus();
}

function clearReply(room) {
  if (room === 'group') state.groupReply = null;
  else state.dmReply = null;
  $(`${room}-reply-bar`).classList.add('hidden');
}

function groupStickersIntoSets(stickers) {
  const setMap = new Map();
  const singles = [];

  for (const s of stickers) {
    if (s.setId) {
      if (!setMap.has(s.setId)) {
        setMap.set(s.setId, {
          id: s.setId,
          name: s.setName || '이모티콘 세트',
          isSet: true,
          items: []
        });
      }
      setMap.get(s.setId).items.push(s);
    } else {
      singles.push(s);
    }
  }

  const groups = [];
  for (const group of setMap.values()) {
    group.items.sort((a, b) => (a.setOrder ?? 0) - (b.setOrder ?? 0));
    groups.push(group);
  }
  if (singles.length > 0) {
    groups.push({
      id: '__single__',
      name: '개별 이모티콘',
      isSet: false,
      items: singles
    });
  }
  return groups;
}

function renderStickerDrawer(room) {
  const drawer = $(`${room}-sticker-drawer`);
  if (state.stickers.length === 0) {
    drawer.innerHTML = `<div class="sticker-drawer-empty">아직 등록된 우리 반 이모티콘이 없어요.<br>선생님이 학급 관리에서 4×3 이모티콘 세트를 추가할 수 있어요.</div>`;
    return;
  }

  const groups = groupStickersIntoSets(state.stickers);
  if (!groups.some((g) => g.id === state.activeStickerSetId)) {
    state.activeStickerSetId = groups[0].id;
  }
  const activeGroup = groups.find((g) => g.id === state.activeStickerSetId) || groups[0];

  const tabsHtml = `
    <div class="sticker-set-tabs" role="tablist">
      ${groups
        .map((g) => {
          const thumb = g.items[0]?.dataUrl || '';
          const active = g.id === activeGroup.id;
          return `
            <button type="button" class="sticker-set-tab ${active ? 'active' : ''}" data-set-tab="${escapeHtml(g.id)}" role="tab" aria-selected="${active}">
              ${thumb ? `<img src="${thumb}" alt="">` : ''}
              <span>${escapeHtml(g.name)}</span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;

  const gridHtml = `
    <div class="sticker-drawer-grid">
      ${activeGroup.items
        .map(
          (s) => `
          <button type="button" class="sticker-btn" data-sticker-id="${escapeHtml(s.id)}" title="${escapeHtml(s.label)}">
            <img src="${s.dataUrl}" alt="${escapeHtml(s.label)}">
            ${activeGroup.isSet ? '' : `<span>${escapeHtml(s.label)}</span>`}
          </button>
        `
        )
        .join('')}
    </div>
  `;

  drawer.innerHTML = tabsHtml + gridHtml;

  drawer.querySelectorAll('[data-set-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      state.activeStickerSetId = tabBtn.dataset.setTab;
      renderStickerDrawer(room);
    });
  });

  drawer.querySelectorAll('.sticker-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleSendSticker(room, btn.dataset.stickerId));
  });
}

/* ==========================================================================
   공지방 (항상 열람 가능 · 댓글 없음 · 확인 취소 불가 · 사진/PDF/링크)
   ========================================================================== */
function syncStudentNoticeCheckSubs(notices) {
  const currentIds = new Set(notices.map((n) => n.id));
  // 사라진 공지 구독 정리
  for (const id of Object.keys(state.noticeCheckUnsubs)) {
    if (!currentIds.has(id)) {
      state.noticeCheckUnsubs[id]();
      delete state.noticeCheckUnsubs[id];
      delete state.myNoticeChecks[id];
    }
  }
  // 새 공지 본인 확인 여부만 구독 (읽기 최소화)
  for (const notice of notices) {
    if (!state.noticeCheckUnsubs[notice.id]) {
      state.noticeCheckUnsubs[notice.id] = subscribeStudentNoticeCheck(
        notice.id,
        state.user.id,
        (val) => {
          state.myNoticeChecks[notice.id] = val;
          renderNotices();
          updateTabBadges();
        }
      );
    }
  }
}

function renderNotices() {
  const container = $('notices-list');
  if (state.notices.length === 0) {
    container.innerHTML = `<div class="chat-empty">아직 등록된 공지사항이 없어요.</div>`;
    return;
  }

  const totalStudents = state.students.length;

  container.innerHTML = state.notices
    .map((n) => {
      const images = Array.isArray(n.images) ? n.images : [];
      const pdfs = Array.isArray(n.pdfs) ? n.pdfs : [];
      const links = Array.isArray(n.links) ? n.links : [];

      const imagesHtml =
        images.length > 0
          ? `<div class="notice-images ${images.length === 1 ? 'single' : ''}">
              ${images
                .map(
                  (img) =>
                    `<img src="${escapeHtml(sanitizeUrl(img.url))}" alt="${escapeHtml(img.name || '공지 사진')}" loading="lazy" data-lightbox="${escapeHtml(sanitizeUrl(img.url))}">`
                )
                .join('')}
            </div>`
          : '';

      const attachItems = [];
      pdfs.forEach((pdf) => {
        attachItems.push(`
          <a class="attach-card" href="${escapeHtml(sanitizeUrl(pdf.url))}" target="_blank" rel="noopener noreferrer">
            <span class="attach-icon pdf">PDF</span>
            <div class="attach-info">
              <div class="attach-name">${escapeHtml(pdf.name || 'PDF 문서')}</div>
              <div class="attach-sub">${formatFileSize(pdf.size)}</div>
            </div>
            <span class="attach-open">열기</span>
          </a>
        `);
      });
      links.forEach((lnk) => {
        const safeHref = sanitizeUrl(lnk.url);
        attachItems.push(`
          <a class="attach-card" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">
            <span class="attach-icon">LINK</span>
            <div class="attach-info">
              <div class="attach-name">${escapeHtml(lnk.title || safeHref)}</div>
              <div class="attach-sub">${escapeHtml(safeHref)}</div>
            </div>
            <span class="attach-open">이동</span>
          </a>
        `);
      });

      const attachmentsHtml =
        attachItems.length > 0 ? `<div class="notice-attachments">${attachItems.join('')}</div>` : '';

      let footerHtml = '';
      if (state.role === 'student') {
        const myCheck = state.myNoticeChecks[n.id];
        if (myCheck) {
          footerHtml = `
            <div class="notice-checked-state">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              <span>확인 완료 (${escapeHtml(formatDateTimeShort(myCheck.checkedAt))})</span>
            </div>
          `;
        } else {
          footerHtml = `
            <button type="button" class="btn-check-notice" data-check-notice="${escapeHtml(n.id)}">
              확인했어요
            </button>
          `;
        }
      } else {
        const checkMap = state.allNoticeChecks?.[n.id] || {};
        const checkedCount = Object.keys(checkMap).length;
        const pct = totalStudents > 0 ? Math.min(100, Math.round((checkedCount / totalStudents) * 100)) : 0;
        footerHtml = `
          <div class="teacher-check-summary">
            <div class="check-progress-wrap">
              <span class="check-progress-text">확인 ${checkedCount} / ${totalStudents}명</span>
              <div class="check-progress-bar">
                <div class="check-progress-fill" style="width:${pct}%"></div>
              </div>
            </div>
            <button type="button" class="btn-outline-sm" data-view-checks="${escapeHtml(n.id)}">명단 보기</button>
          </div>
        `;
      }

      const teacherActions =
        state.role === 'teacher'
          ? `
            <div class="notice-admin-btns">
              <button type="button" class="notice-admin-btn" data-pin-notice="${escapeHtml(n.id)}" data-pinned="${n.pinned ? '1' : '0'}">${n.pinned ? '고정 해제' : '고정'}</button>
              <button type="button" class="notice-admin-btn danger" data-del-notice="${escapeHtml(n.id)}">삭제</button>
            </div>
          `
          : '';

      return `
        <article class="notice-card ${n.pinned ? 'pinned' : ''}">
          <div class="notice-meta">
            <div class="notice-meta-left">
              ${n.pinned ? '<span class="pin-badge">고정</span>' : ''}
              <span>${escapeHtml(n.authorName || '선생님')} · ${escapeHtml(formatDateTimeShort(n.createdAt))}</span>
            </div>
            ${teacherActions}
          </div>
          <h3 class="notice-title">${escapeHtml(n.title || '')}</h3>
          <p class="notice-content">${escapeHtml(n.content || '')}</p>
          ${imagesHtml}
          ${attachmentsHtml}
          <div class="notice-footer">${footerHtml}</div>
        </article>
      `;
    })
    .join('');

  // 이벤트 연결
  container.querySelectorAll('[data-lightbox]').forEach((img) => {
    img.addEventListener('click', () => {
      $('lightbox-img').src = img.dataset.lightbox;
      $('image-lightbox').classList.remove('hidden');
    });
  });

  container.querySelectorAll('[data-check-notice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const noticeId = btn.dataset.checkNotice;
      btn.disabled = true;
      btn.textContent = '기록하는 중...';
      try {
        await confirmNoticeRead(noticeId, state.user.id, state.user.name);
        showToast('공지 확인이 완료되었어요.');
      } catch (err) {
        console.error(err);
        btn.disabled = false;
        btn.textContent = '확인했어요';
        showToast('확인 처리에 실패했어요.');
      }
    });
  });

  container.querySelectorAll('[data-view-checks]').forEach((btn) => {
    btn.addEventListener('click', () => openNoticeChecksSheet(btn.dataset.viewChecks));
  });

  container.querySelectorAll('[data-pin-notice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextPinned = btn.dataset.pinned !== '1';
      await toggleNoticePin(btn.dataset.pinNotice, nextPinned);
      showToast(nextPinned ? '공지를 상단에 고정했어요.' : '상단 고정을 해제했어요.');
    });
  });

  container.querySelectorAll('[data-del-notice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 공지를 삭제할까요?')) return;
      await deleteNotice(btn.dataset.delNotice);
      showToast('공지를 삭제했어요.');
    });
  });
}

function openNoticeChecksSheet(noticeId) {
  const notice = state.notices.find((n) => n.id === noticeId);
  const checkMap = state.allNoticeChecks?.[noticeId] || {};

  const checkedList = [];
  const missingList = [];
  for (const stu of state.students) {
    if (checkMap[stu.id]) {
      checkedList.push({ name: stu.name, checkedAt: checkMap[stu.id].checkedAt });
    } else {
      missingList.push({ name: stu.name });
    }
  }

  $('checks-sheet-title').textContent = `확인 현황 (${checkedList.length}/${state.students.length}명)`;
  $('checks-sheet-body').innerHTML = `
    <p class="help-text">${escapeHtml(notice?.title || '')}</p>
    <div class="check-group-title">아직 안 본 학생 (${missingList.length}명)</div>
    <div class="check-name-grid">
      ${
        missingList.length > 0
          ? missingList.map((s) => `<span class="name-chip missing">${escapeHtml(s.name)}</span>`).join('')
          : '<span class="help-text">모든 학생이 확인했어요!</span>'
      }
    </div>
    <div class="check-group-title">확인 완료 (${checkedList.length}명)</div>
    <div class="check-name-grid">
      ${
        checkedList.length > 0
          ? checkedList
              .map((s) => `<span class="name-chip done">${escapeHtml(s.name)}</span>`)
              .join('')
          : '<span class="help-text">아직 확인한 학생이 없어요.</span>'
      }
    </div>
  `;
  $('notice-checks-sheet').classList.remove('hidden');
}

function openNoticeComposeModal() {
  state.draftNoticeImages = [];
  state.draftNoticePdfs = [];
  state.draftNoticeLinks = [];
  $('notice-title-input').value = '';
  $('notice-content-input').value = '';
  $('notice-pin-toggle').checked = false;
  $('notice-link-title').value = '';
  $('notice-link-url').value = '';
  $('notice-upload-progress').classList.add('hidden');
  renderNoticeDraftPreviews();
  $('notice-compose-modal').classList.remove('hidden');
}

function handleNoticeImagePick(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  for (const f of files) {
    if (state.draftNoticeImages.length >= 5) {
      showToast('사진은 최대 5장까지 첨부할 수 있어요.');
      break;
    }
    state.draftNoticeImages.push(f);
  }
  renderNoticeDraftPreviews();
}

function handleNoticePdfPick(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  for (const f of files) {
    if (f.size > 15 * 1024 * 1024) {
      showToast(`'${f.name}' 파일이 15MB를 초과해요.`);
      continue;
    }
    state.draftNoticePdfs.push(f);
  }
  renderNoticeDraftPreviews();
}

function handleAddNoticeLink() {
  const title = $('notice-link-title').value.trim();
  let url = $('notice-link-url').value.trim();
  if (!url) {
    showToast('링크 주소를 입력해 주세요.');
    return;
  }
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  state.draftNoticeLinks.push({ title: title || url, url });
  $('notice-link-title').value = '';
  $('notice-link-url').value = '';
  renderNoticeDraftPreviews();
}

function renderNoticeDraftPreviews() {
  const imgWrap = $('notice-image-previews');
  imgWrap.innerHTML = '';
  state.draftNoticeImages.forEach((file, idx) => {
    const url = URL.createObjectURL(file);
    const box = document.createElement('div');
    box.className = 'preview-thumb';
    box.innerHTML = `<img src="${url}" alt="첨부 사진"><button type="button" class="preview-remove" aria-label="제거">×</button>`;
    box.querySelector('.preview-remove').addEventListener('click', () => {
      URL.revokeObjectURL(url);
      state.draftNoticeImages.splice(idx, 1);
      renderNoticeDraftPreviews();
    });
    imgWrap.appendChild(box);
  });

  const pdfWrap = $('notice-pdf-previews');
  pdfWrap.innerHTML = '';
  state.draftNoticePdfs.forEach((file, idx) => {
    const item = document.createElement('div');
    item.className = 'file-preview-item';
    item.innerHTML = `<span>PDF · ${escapeHtml(file.name)} (${formatFileSize(file.size)})</span><button type="button" class="btn-text-danger">제거</button>`;
    item.querySelector('button').addEventListener('click', () => {
      state.draftNoticePdfs.splice(idx, 1);
      renderNoticeDraftPreviews();
    });
    pdfWrap.appendChild(item);
  });

  const linkWrap = $('notice-link-previews');
  linkWrap.innerHTML = '';
  state.draftNoticeLinks.forEach((lnk, idx) => {
    const item = document.createElement('div');
    item.className = 'file-preview-item';
    item.innerHTML = `<span>링크 · ${escapeHtml(lnk.title)}</span><button type="button" class="btn-text-danger">제거</button>`;
    item.querySelector('button').addEventListener('click', () => {
      state.draftNoticeLinks.splice(idx, 1);
      renderNoticeDraftPreviews();
    });
    linkWrap.appendChild(item);
  });
}

async function handlePublishNotice() {
  const title = $('notice-title-input').value.trim();
  const content = $('notice-content-input').value.trim();
  if (!title || !content) {
    showToast('공지 제목과 내용을 입력해 주세요.');
    return;
  }

  const btn = $('btn-notice-publish');
  const prog = $('notice-upload-progress');
  const progText = $('notice-upload-text');
  btn.disabled = true;
  prog.classList.remove('hidden');

  try {
    await publishNotice({
      title,
      content,
      pinned: $('notice-pin-toggle').checked,
      imageFiles: state.draftNoticeImages,
      pdfFiles: state.draftNoticePdfs,
      links: state.draftNoticeLinks,
      authorName: state.user.name,
      onProgress: (txt) => { progText.textContent = txt; }
    });
    $('notice-compose-modal').classList.add('hidden');
    showToast('공지를 등록했어요.');
  } catch (err) {
    console.error(err);
    showToast('공지 등록에 실패했어요. (사진·PDF 첨부 시 Firebase Storage 활성화 여부를 확인해 주세요.)');
  } finally {
    btn.disabled = false;
    prog.classList.add('hidden');
  }
}

/* ==========================================================================
   교사 관리 모달 (학생 · 시간/설정 · 욕설 차단 · 이모티콘)
   ========================================================================== */
function openAdminModal() {
  syncAdminSettingsForm();
  renderAdminStudents();
  renderAdminWordChips();
  renderAdminFilterLogs();
  renderAdminStickers();
  $('admin-modal').classList.remove('hidden');
}

function renderAdminStudents() {
  if (state.role !== 'teacher') return;
  $('admin-student-count').textContent = String(state.students.length);
  const list = $('admin-student-list');

  if (state.students.length === 0) {
    list.innerHTML = `<div class="chat-empty" style="padding:28px 12px;">아직 등록된 학생이 없어요.<br>위에서 24명 이름을 한꺼번에 등록해 보세요.</div>`;
    return;
  }

  list.innerHTML = state.students
    .map((s) => {
      const bound = Boolean(s.boundUid);
      return `
        <div class="student-item" data-sid="${escapeHtml(s.id)}">
          <div class="student-item-top">
            <div class="student-info">
              <span class="student-name">${escapeHtml(s.name)}</span>
              <span class="student-pin">PIN ${escapeHtml(s.pin || '----')}</span>
              <span class="status-tag ${bound ? 'bound' : 'unbound'}">${bound ? '기기 연결됨' : '미연결'}</span>
              ${s.muted ? '<span class="status-tag muted">채팅 제한</span>' : ''}
            </div>
          </div>
          <div class="student-actions">
            ${bound ? '<button type="button" class="mini-btn" data-act="unbind">기기 잠금 해제</button>' : ''}
            <button type="button" class="mini-btn" data-act="repin">PIN 변경</button>
            <button type="button" class="mini-btn" data-act="mute">${s.muted ? '채팅 제한 풀기' : '채팅 제한'}</button>
            <button type="button" class="mini-btn danger" data-act="delete">삭제</button>
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('.student-item').forEach((card) => {
    const stu = state.students.find((s) => s.id === card.dataset.sid);
    if (!stu) return;

    card.querySelector('[data-act="unbind"]')?.addEventListener('click', async () => {
      if (!confirm(`${stu.name} 학생의 기기 잠금을 해제할까요?\n기존 휴대폰은 로그아웃되고 새 휴대폰에서 다시 등록할 수 있어요.`)) return;
      await resetStudentDevice(stu.id);
      showToast(`${stu.name} 학생의 기기 잠금을 해제했어요.`);
    });

    card.querySelector('[data-act="repin"]')?.addEventListener('click', async () => {
      const suggested = generateRandomPin();
      const nextPin = prompt(`${stu.name} 학생의 새 PIN을 입력하세요 (비우면 취소).\n변경하면 기존 기기는 즉시 로그아웃됩니다.`, suggested);
      if (!nextPin || !nextPin.trim()) return;
      await changeStudentPin(stu, nextPin.trim());
      showToast(`${stu.name} 학생의 PIN을 ${nextPin.trim()}로 변경했어요.`);
    });

    card.querySelector('[data-act="mute"]')?.addEventListener('click', async () => {
      const nextMuted = !stu.muted;
      await setStudentMuted(stu.id, nextMuted);
      showToast(nextMuted ? `${stu.name} 학생의 전체 채팅을 제한했어요.` : `${stu.name} 학생의 채팅 제한을 풀었어요.`);
    });

    card.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
      if (!confirm(`${stu.name} 학생 계정을 삭제할까요?`)) return;
      await deleteStudentAccount(stu);
      showToast(`${stu.name} 학생 계정을 삭제했어요.`);
    });
  });
}

async function handleAddSingleStudent() {
  const nameInput = $('admin-new-student-name');
  const pinInput = $('admin-new-student-pin');
  const name = nameInput.value.trim();
  if (!name) { showToast('학생 이름을 입력해 주세요.'); return; }

  try {
    const created = await createStudent(name, pinInput.value.trim());
    nameInput.value = '';
    pinInput.value = '';
    showToast(`${created.name} 학생을 등록했어요. (PIN: ${created.pin})`);
  } catch (err) {
    showToast(err?.message || '학생 등록에 실패했어요.');
  }
}

async function handleBulkAddStudents() {
  const raw = $('admin-bulk-names').value;
  const names = raw
    .split(/\r?\n/)
    .map((n) => n.trim())
    .filter(Boolean);

  if (names.length === 0) {
    showToast('등록할 학생 이름을 한 줄에 한 명씩 입력해 주세요.');
    return;
  }

  const btn = $('btn-bulk-add-students');
  btn.disabled = true;
  let successCount = 0;

  for (const name of names) {
    try {
      await createStudent(name, generateRandomPin());
      successCount++;
    } catch {
      // 중복 등은 건너뜀
    }
  }

  btn.disabled = false;
  $('admin-bulk-names').value = '';
  showToast(`${successCount}명의 학생 계정을 발급했어요.`);
}

async function handleCopyStudentPins() {
  if (state.students.length === 0) {
    showToast('복사할 학생 명단이 없어요.');
    return;
  }
  const lines = state.students.map((s, idx) => `${idx + 1}. ${s.name} — PIN: ${s.pin}`);
  await copyText(lines.join('\n'));
  showToast('학생 이름·PIN 명단을 복사했어요.');
}

function syncAdminSettingsForm() {
  const s = state.settings;
  $('set-manual-lock').checked = Boolean(s.manualLock);
  $('set-schedule-enabled').checked = Boolean(s.scheduleEnabled);
  $('set-allow-start').value = s.allowStart || '08:00';
  $('set-allow-end').value = s.allowEnd || '21:00';
  $('set-lock-weekends').checked = Boolean(s.lockWeekends);
  $('set-lock-dm-night').checked = Boolean(s.lockDmAtNight);
  $('set-profanity-enabled').checked = s.profanityEnabled !== false;
  $('set-app-name').value = state.meta?.appName || '우리 반 톡';
  $('set-teacher-name').value = state.meta?.teacherName || '선생님';
}

async function quickSaveToggle(key, value) {
  try {
    await updateSettingsAndMeta({ settingsPatch: { [key]: value } });
    showToast('설정을 바로 반영했어요.');
  } catch {
    showToast('설정 저장에 실패했어요.');
  }
}

async function handleSaveSettings() {
  try {
    await updateSettingsAndMeta({
      settingsPatch: {
        manualLock: $('set-manual-lock').checked,
        scheduleEnabled: $('set-schedule-enabled').checked,
        allowStart: $('set-allow-start').value || '08:00',
        allowEnd: $('set-allow-end').value || '21:00',
        lockWeekends: $('set-lock-weekends').checked,
        lockDmAtNight: $('set-lock-dm-night').checked
      },
      metaPatch: {
        appName: $('set-app-name').value.trim() || '우리 반 톡',
        teacherName: $('set-teacher-name').value.trim() || '선생님'
      }
    });
    showToast('설정을 저장했어요.');
  } catch {
    showToast('설정 저장에 실패했어요.');
  }
}

async function handleChangeTeacherPin() {
  const nextPin = $('set-new-teacher-pin').value.trim();
  if (nextPin.length < 6) {
    showToast('선생님 비밀번호는 6자리 이상 입력해 주세요.');
    return;
  }
  if (!confirm('선생님 비밀번호를 변경할까요? 다른 기기의 선생님 로그인은 자동으로 해제됩니다.')) return;
  try {
    await changeTeacherPassword(nextPin);
    $('set-new-teacher-pin').value = '';
    showToast('선생님 비밀번호를 변경했어요.');
  } catch {
    showToast('비밀번호 변경에 실패했어요.');
  }
}

/* 욕설 차단 관리 */
function getCustomWordList(key) {
  const obj = state.settings?.[key];
  if (!obj) return [];
  return Array.isArray(obj) ? obj.filter(Boolean) : Object.values(obj).filter(Boolean);
}

function runProfanityCheck(text) {
  return checkProfanity(text, {
    enabled: state.settings.profanityEnabled !== false,
    customBadWords: getCustomWordList('customBadWords'),
    customAllowWords: getCustomWordList('customAllowWords')
  });
}

function renderAdminWordChips() {
  renderChipSection('customBadWords', 'custom-badword-chips');
  renderChipSection('customAllowWords', 'custom-allowword-chips');
}

function renderChipSection(settingKey, containerId) {
  const container = $(containerId);
  const words = getCustomWordList(settingKey);
  if (words.length === 0) {
    container.innerHTML = `<span class="help-text">등록된 단어가 없어요.</span>`;
    return;
  }
  container.innerHTML = words
    .map(
      (w, idx) =>
        `<span class="word-chip">${escapeHtml(w)}<button type="button" data-idx="${idx}" aria-label="삭제">×</button></span>`
    )
    .join('');

  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = words.filter((_, i) => i !== Number(btn.dataset.idx));
      await updateSettingsAndMeta({ settingsPatch: { [settingKey]: next } });
    });
  });
}

async function handleAddFilterWord(settingKey, inputId) {
  const input = $(inputId);
  const word = input.value.trim();
  if (!word) return;
  const words = getCustomWordList(settingKey);
  if (words.includes(word)) {
    showToast('이미 등록된 단어예요.');
    return;
  }
  await updateSettingsAndMeta({ settingsPatch: { [settingKey]: [...words, word] } });
  input.value = '';
  showToast('단어를 추가했어요.');
}

function renderAdminFilterLogs() {
  const container = $('admin-filter-logs');
  if (state.filterLogs.length === 0) {
    container.innerHTML = `<div class="help-text">차단된 기록이 없어요.</div>`;
    return;
  }
  container.innerHTML = state.filterLogs
    .map(
      (log) => `
      <div class="log-item">
        <div class="log-item-head">
          <span><strong>${escapeHtml(log.studentName || '')}</strong> · ${log.room === 'dm' ? '1:1 대화' : '전체 대화방'}</span>
          <span>${escapeHtml(formatDateTimeShort(log.createdAt))}</span>
        </div>
        <div>감지 단어: <span class="log-item-word">${escapeHtml(log.matchedWord || '')}</span></div>
        <div class="help-text mt-8">내용: ${escapeHtml(log.snippet || '')}</div>
      </div>
    `
    )
    .join('');
}

async function handleClearFilterLogs() {
  if (state.filterLogs.length === 0) return;
  if (!confirm('차단 기록을 모두 비울까요?')) return;
  await clearFilterLogs();
  showToast('차단 기록을 비웠어요.');
}

/* 채팅 기록 초기화 (교사 전용) */
async function handleResetGroupChat() {
  if (state.role !== 'teacher') return;
  if (!confirm('전체 대화방의 모든 채팅 기록을 초기화할까요?\n삭제한 대화는 복구할 수 없어요.')) return;
  try {
    const count = await clearGroupMessages();
    clearReply('group');
    state.groupLimit = 40;
    showToast(count > 0 ? `전체 대화방 기록 ${count}건을 초기화했어요.` : '초기화할 대화가 없어요.');
  } catch (err) {
    console.error(err);
    showToast('채팅 기록 초기화에 실패했어요.');
  }
}

async function handleResetCurrentDmChat() {
  if (state.role !== 'teacher' || !state.dmActiveStudentId) return;
  const targetName = state.dmActiveStudentName || '학생';
  if (!confirm(`${targetName} 학생과의 1:1 대화 기록을 모두 초기화할까요?\n삭제한 대화는 복구할 수 없어요.`)) return;
  try {
    const count = await clearStudentDmMessages(state.dmActiveStudentId);
    clearReply('dm');
    state.dmLimit = 40;
    showToast(count > 0 ? `${targetName} 학생과의 대화 ${count}건을 초기화했어요.` : '초기화할 대화가 없어요.');
  } catch (err) {
    console.error(err);
    showToast('1:1 대화 초기화에 실패했어요.');
  }
}

async function handleResetAllDmChats() {
  if (state.role !== 'teacher') return;
  if (!confirm('모든 학생과의 1:1 대화 기록을 전부 초기화할까요?\n삭제한 대화는 복구할 수 없어요.')) return;
  try {
    const count = await clearAllDmMessages(state.students.map((s) => s.id));
    clearReply('dm');
    showToast(count > 0 ? `1:1 대화 기록 ${count}건을 모두 초기화했어요.` : '초기화할 1:1 대화가 없어요.');
  } catch (err) {
    console.error(err);
    showToast('1:1 대화 초기화에 실패했어요.');
  }
}

/* 커스텀 이모티콘 관리 (4×3 세트 자동 자르기 + 개별 등록) */
const MAX_STICKERS = 360; // 최대 30세트(360개)

function switchStickerUploadMode(mode) {
  const isSheet = mode !== 'single';
  $('btn-sticker-mode-sheet')?.classList.toggle('active', isSheet);
  $('btn-sticker-mode-single')?.classList.toggle('active', !isSheet);
  $('sticker-mode-sheet')?.classList.toggle('hidden', !isSheet);
  $('sticker-mode-single')?.classList.toggle('hidden', isSheet);
}

async function handlePickStickerSheet(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  state.pendingSheetFile = file;
  await reslicePendingStickerSheet();
}

async function reslicePendingStickerSheet() {
  if (!state.pendingSheetFile) return;
  const removeWhiteBg = Boolean($('opt-sticker-remove-bg')?.checked);
  const insetPct = Number($('opt-sticker-inset')?.value || 0);
  $('opt-sticker-inset-val').textContent = `${insetPct}%`;

  try {
    const prevSelected = new Map(state.pendingSheetCells.map((c) => [c.index, c.selected]));
    const sliced = await sliceStickerSheetToDataUrls(state.pendingSheetFile, {
      cols: 4,
      rows: 3,
      size: 160,
      removeWhiteBg,
      insetRatio: insetPct / 100
    });
    state.pendingSheetCells = sliced.map((cell) => ({
      ...cell,
      selected: prevSelected.has(cell.index) ? prevSelected.get(cell.index) : !cell.isEmpty
    }));
    // 모두 빈 칸으로 오판되는 특수 이미지 방지
    if (state.pendingSheetCells.every((c) => !c.selected)) {
      state.pendingSheetCells.forEach((c) => { c.selected = true; });
    }
    renderPendingStickerSheet();
    $('sticker-sheet-preview').classList.remove('hidden');
  } catch (err) {
    console.error(err);
    showToast(err?.message || '4×3 이미지를 자르지 못했어요.');
  }
}

function renderPendingStickerSheet() {
  const grid = $('sticker-sheet-grid');
  const selectedCount = state.pendingSheetCells.filter((c) => c.selected).length;
  $('sticker-sheet-count-text').textContent = `${selectedCount}/12개 선택됨 (누르면 제외/포함)`;
  const saveBtn = $('btn-save-sticker-set');
  saveBtn.textContent = `${selectedCount}개 세트로 등록하기`;
  saveBtn.disabled = selectedCount === 0;

  grid.innerHTML = state.pendingSheetCells
    .map(
      (cell) => `
      <button type="button" class="sheet-cell-btn ${cell.selected ? '' : 'excluded'}" data-cell-idx="${cell.index}" aria-pressed="${cell.selected}">
        <span class="sheet-cell-badge">${cell.index + 1}</span>
        <img src="${cell.dataUrl}" alt="이모티콘 ${cell.index + 1}">
      </button>
    `
    )
    .join('');

  grid.querySelectorAll('.sheet-cell-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.cellIdx);
      const cell = state.pendingSheetCells.find((c) => c.index === idx);
      if (!cell) return;
      cell.selected = !cell.selected;
      renderPendingStickerSheet();
    });
  });
}

function clearPendingStickerSheet() {
  state.pendingSheetFile = null;
  state.pendingSheetCells = [];
  $('sticker-sheet-grid').innerHTML = '';
  $('sticker-sheet-preview').classList.add('hidden');
}

async function handleSaveStickerSet() {
  if (state.role !== 'teacher') return;
  const chosen = state.pendingSheetCells.filter((c) => c.selected);
  if (chosen.length === 0) {
    showToast('등록할 이모티콘을 1개 이상 선택해 주세요.');
    return;
  }
  if (state.stickers.length + chosen.length > MAX_STICKERS) {
    showToast(`우리 반 이모티콘은 최대 ${MAX_STICKERS}개까지 등록할 수 있어요.`);
    return;
  }

  const existingSetCount = groupStickersIntoSets(state.stickers).filter((g) => g.isSet).length;
  const setName = $('input-sticker-set-name').value.trim() || `이모티콘 세트 ${existingSetCount + 1}`;
  const btn = $('btn-save-sticker-set');
  btn.disabled = true;
  btn.textContent = '등록하는 중...';

  try {
    const newSetId = await addStickerSet({
      setName,
      items: chosen.map((c, idx) => ({
        label: `${setName} ${idx + 1}`,
        dataUrl: c.dataUrl
      }))
    });
    state.activeStickerSetId = newSetId;
    $('input-sticker-set-name').value = '';
    clearPendingStickerSheet();
    showToast(`'${setName}' 이모티콘 ${chosen.length}개를 세트로 등록했어요!`);
  } catch (err) {
    console.error(err);
    showToast('이모티콘 세트 등록에 실패했어요.');
  } finally {
    btn.disabled = false;
  }
}

async function handlePickStickerFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const dataUrl = await compressStickerToDataUrl(file, 160);
    state.pendingStickerDataUrl = dataUrl;
    $('sticker-preview-img').src = dataUrl;
    $('sticker-upload-preview').classList.remove('hidden');
  } catch (err) {
    showToast(err?.message || '이미지를 불러올 수 없어요.');
  }
}

async function handleSaveSticker() {
  if (state.role !== 'teacher') return;
  if (!state.pendingStickerDataUrl) return;
  if (state.stickers.length >= MAX_STICKERS) {
    showToast(`우리 반 이모티콘은 최대 ${MAX_STICKERS}개까지 등록할 수 있어요.`);
    return;
  }
  const label = $('input-sticker-label').value.trim() || `이모티콘 ${state.stickers.length + 1}`;
  try {
    await addSticker({ label, dataUrl: state.pendingStickerDataUrl });
    state.pendingStickerDataUrl = '';
    $('input-sticker-label').value = '';
    $('sticker-upload-preview').classList.add('hidden');
    showToast('우리 반 이모티콘을 등록했어요!');
  } catch {
    showToast('이모티콘 등록에 실패했어요.');
  }
}

function renderAdminStickers() {
  $('admin-sticker-count').textContent = String(state.stickers.length);
  const container = $('admin-sticker-grid');
  if (state.stickers.length === 0) {
    container.innerHTML = `<div class="help-text">아직 등록된 이모티콘이 없어요. 위에서 4×3 이모티콘 사진을 올려 세트를 만들어 보세요.</div>`;
    return;
  }

  const groups = groupStickersIntoSets(state.stickers);
  container.innerHTML = groups
    .map(
      (g) => `
      <div class="admin-sticker-set-card">
        <div class="admin-sticker-set-head">
          <div class="admin-sticker-set-title">
            <span>${escapeHtml(g.name)}</span>
            <span class="admin-sticker-set-count">${g.items.length}개</span>
          </div>
          ${
            g.isSet
              ? `<button type="button" class="mini-btn danger" data-del-set="${escapeHtml(g.id)}">세트 삭제</button>`
              : ''
          }
        </div>
        <div class="admin-sticker-set-grid">
          ${g.items
            .map(
              (s) => `
              <div class="admin-sticker-mini" title="${escapeHtml(s.label)}">
                <img src="${s.dataUrl}" alt="${escapeHtml(s.label)}">
                <button type="button" class="admin-sticker-mini-del" data-del-sticker="${escapeHtml(s.id)}" aria-label="삭제">×</button>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-del-set]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetGroup = groups.find((g) => g.id === btn.dataset.delSet);
      if (!targetGroup) return;
      if (!confirm(`'${targetGroup.name}' 세트의 이모티콘 ${targetGroup.items.length}개를 모두 삭제할까요?`)) return;
      try {
        await deleteStickerSet(targetGroup.items.map((x) => x.id));
        showToast(`'${targetGroup.name}' 세트를 삭제했어요.`);
      } catch {
        showToast('세트 삭제에 실패했어요.');
      }
    });
  });

  container.querySelectorAll('[data-del-sticker]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 이모티콘을 삭제할까요?')) return;
      await deleteSticker(btn.dataset.delSticker);
      showToast('이모티콘을 삭제했어요.');
    });
  });
}

/* ==========================================================================
   유틸리티 함수
   ========================================================================== */
function insertNewlineAtCursor(textarea) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const val = textarea.value;
  textarea.value = val.slice(0, start) + '\n' + val.slice(end);
  textarea.selectionStart = textarea.selectionEnd = start + 1;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(url) {
  const s = String(url || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  return '#';
}

function getInitials(name) {
  const clean = String(name || '').trim();
  if (!clean) return '?';
  return clean.length >= 2 ? clean.slice(-2) : clean;
}

function getAvatarColors(name) {
  const s = String(name || '');
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function formatDateKey(ts) {
  const d = new Date(ts || Date.now());
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function formatDateLabel(ts) {
  const d = new Date(ts || Date.now());
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`;
}

function formatTimeHM(ts) {
  const d = new Date(ts || Date.now());
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 || 12;
  return `${ampm} ${h12}:${m}`;
}

function formatShortTime(ts) {
  const d = new Date(ts || Date.now());
  const now = new Date();
  if (formatDateKey(ts) === formatDateKey(now.getTime())) {
    return formatTimeHM(ts);
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function formatDateTimeShort(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const mm = d.getMonth() + 1;
  const dd = d.getDate();
  return `${mm}/${dd} ${formatTimeHM(ts)}`;
}

function formatFileSize(bytes) {
  if (!bytes) return 'PDF 문서';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function isNearBottom(el) {
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
}

function scrollToBottom(elId) {
  const el = $(elId);
  if (el) el.scrollTop = el.scrollHeight;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}
