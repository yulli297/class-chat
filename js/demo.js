import { checkProfanity } from './profanity.js';

/**
 * Firebase 연결 전에도 실제 UI·UX와 핵심 기능을 바로 체험해 볼 수 있는 예시 화면(데모) 모듈
 */

function makeStickerSvg(bg, fg, emojiText, subText) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
    <rect width="160" height="160" rx="34" fill="${bg}"/>
    <text x="80" y="78" text-anchor="middle" font-size="38" font-weight="800" fill="${fg}" font-family="sans-serif">${emojiText}</text>
    <text x="80" y="122" text-anchor="middle" font-size="22" font-weight="700" fill="${fg}" font-family="sans-serif">${subText}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeSamplePhotoSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="420" viewBox="0 0 720 420">
    <rect width="720" height="420" fill="#eef6ff"/>
    <rect x="0" y="290" width="720" height="130" fill="#dcfce7"/>
    <circle cx="570" cy="96" r="42" fill="#fde047"/>
    <rect x="130" y="150" width="460" height="170" rx="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="3"/>
    <text x="360" y="218" text-anchor="middle" font-size="30" font-weight="700" fill="#0f172a" font-family="sans-serif">가을 현장체험학습 안내</text>
    <text x="360" y="262" text-anchor="middle" font-size="20" fill="#475569" font-family="sans-serif">예시 공지 첨부 사진 (클릭하면 크게 보여요)</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function launchDemoMode() {
  const $ = (id) => document.getElementById(id);
  const now = Date.now();
  const min = 60 * 1000;

  const stickers = [
    { id: 'st1', label: '최고야', dataUrl: makeStickerSvg('#eff6ff', '#1d4ed8', 'GOOD', '최고야!') },
    { id: 'st2', label: '화이팅', dataUrl: makeStickerSvg('#fef3c7', '#b45309', 'GO!', '화이팅') },
    { id: 'st3', label: '안녕', dataUrl: makeStickerSvg('#dcfce7', '#15803d', 'HI', '안녕~') },
    { id: 'st4', label: '고마워', dataUrl: makeStickerSvg('#fce7f3', '#be185d', 'THX', '고마워') }
  ];
  const stickersMap = Object.fromEntries(stickers.map((s) => [s.id, s]));

  const sampleStudents = [
    '김민수', '이서연', '박지훈', '최수아', '정우진', '강하은',
    '조도윤', '윤서윤', '장시우', '임지유', '한예준', '오채원',
    '서주원', '신지아', '권하준', '황서현', '안유준', '송다은',
    '전선우', '홍지민', '유연우', '고수빈', '문은우', '양소율'
  ].map((name, i) => ({
    id: `stu_${i + 1}`,
    name,
    pin: String(1200 + i * 37),
    boundUid: i < 20 ? `demo_uid_${i}` : '',
    muted: false
  }));

  const demo = {
    role: 'student', // 'student' | 'teacher'
    activeTab: 'group',
    student: sampleStudents[0], // 김민수
    dmActiveStudent: sampleStudents[0],
    groupReply: null,
    dmReply: null,
    cooldownUntil: 0,
    cooldownTimer: null,
    groupMessages: [
      {
        id: 'g1',
        senderId: 'teacher',
        senderName: '선생님',
        senderRole: 'teacher',
        text: '얘들아 오늘 체육 시간에 운동화 꼭 챙겨 오고, 공지방에 올린 체험학습 안내도 확인해 주세요!',
        createdAt: now - 42 * min
      },
      {
        id: 'g2',
        senderId: 'stu_2',
        senderName: '이서연',
        senderRole: 'student',
        text: '네 선생님! 방금 확인했어요',
        createdAt: now - 39 * min
      },
      {
        id: 'g3',
        senderId: 'stu_2',
        senderName: '이서연',
        senderRole: 'student',
        text: '혹시 물병도 꼭 가져가야 하나요?',
        createdAt: now - 39 * min + 15000
      },
      {
        id: 'g4',
        senderId: 'teacher',
        senderName: '선생님',
        senderRole: 'teacher',
        text: '응 개인 물병 꼭 챙겨 오세요 :)',
        replyTo: { id: 'g3', senderName: '이서연', preview: '혹시 물병도 꼭 가져가야 하나요?' },
        createdAt: now - 36 * min
      },
      {
        id: 'g5',
        senderId: 'stu_3',
        senderName: '박지훈',
        senderRole: 'student',
        text: '',
        stickerId: 'st1',
        createdAt: now - 25 * min
      },
      {
        id: 'g6',
        senderId: 'stu_1',
        senderName: '김민수',
        senderRole: 'student',
        text: '선생님 저도 공지 확인했어요! 내일 봐요',
        createdAt: now - 8 * min
      }
    ],
    dmMap: {
      stu_1: [
        {
          id: 'd1',
          senderId: 'stu_1',
          senderName: '김민수',
          senderRole: 'student',
          text: '선생님 저 내일 치과 진료 때문에 1교시 조금 늦을 것 같아요.',
          createdAt: now - 30 * min
        },
        {
          id: 'd2',
          senderId: 'teacher',
          senderName: '선생님',
          senderRole: 'teacher',
          text: '알려줘서 고마워 민수야! 조심히 치료받고 천천히 등교해도 괜찮아.',
          createdAt: now - 26 * min
        }
      ],
      stu_2: [
        {
          id: 'd3',
          senderId: 'stu_2',
          senderName: '이서연',
          senderRole: 'student',
          text: '선생님 수학 익힘책 42쪽 4번 문제가 잘 이해가 안 돼요!',
          createdAt: now - 4 * min
        }
      ],
      stu_4: [
        {
          id: 'd4',
          senderId: 'stu_4',
          senderName: '최수아',
          senderRole: 'student',
          text: '선생님 체험학습 모둠표 내일 정하나요?',
          createdAt: now - 15 * min
        }
      ]
    },
    unreadForTeacher: { stu_2: true, stu_4: true },
    notices: [
      {
        id: 'n1',
        title: '이번 주 금요일 현장체험학습 준비물 안내',
        content: '금요일 오전 8시 40분까지 교실로 등교합니다.\n편한 운동화와 개인 물병, 필기도구를 꼭 챙겨 오세요.\n자세한 일정표는 아래 PDF 파일에서 확인할 수 있습니다.',
        pinned: true,
        authorName: '선생님',
        createdAt: now - 90 * min,
        images: [{ url: makeSamplePhotoSvg(), name: '체험학습_안내.png' }],
        pdfs: [{ url: '#', name: '2026_현장체험학습_가정통신문.pdf', size: 1240000 }],
        links: [{ title: '체험학습 장소 지도 보기', url: 'https://map.naver.com' }]
      },
      {
        id: 'n2',
        title: '다음 주 월요일 미술 준비물',
        content: '사인펜과 색연필, 풀·가위를 챙겨 오세요.\n공지 확인 후 아래 버튼을 꼭 눌러 주세요.',
        pinned: false,
        authorName: '선생님',
        createdAt: now - 24 * 60 * min,
        images: [],
        pdfs: [],
        links: []
      }
    ],
    noticeChecks: {
      n1: Object.fromEntries(sampleStudents.slice(1, 19).map((s) => [s.id, { name: s.name, checkedAt: now - 20 * min }])),
      n2: Object.fromEntries(sampleStudents.slice(0, 22).map((s) => [s.id, { name: s.name, checkedAt: now - 5 * 60 * min }]))
    }
  };

  // 데모 전용 역할 전환 바 삽입 (최상단 얇은 바)
  let demoBar = $('demo-role-bar');
  if (!demoBar) {
    demoBar = document.createElement('div');
    demoBar.id = 'demo-role-bar';
    demoBar.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;padding:6px 12px;background:#111111;color:#ffffff;font-size:12px;flex-shrink:0;';
    demoBar.innerHTML = `
      <span style="font-weight:600;opacity:0.9;">예시 화면 체험 중</span>
      <div style="display:flex;gap:6px;">
        <button type="button" id="demo-as-student" style="padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:#0095f6;color:#fff;">학생 화면</button>
        <button type="button" id="demo-as-teacher" style="padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:#27272a;color:#d4d4d8;">선생님 화면</button>
      </div>
    `;
    $('view-app').prepend(demoBar);
  }

  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  $('view-app').classList.add('active');

  const esc = (s) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtHM = (ts) => {
    const d = new Date(ts);
    const h = d.getHours();
    return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const showToast = (msg) => {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  };

  function setRole(role) {
    demo.role = role;
    const isTeacher = role === 'teacher';
    $('demo-as-student').style.background = isTeacher ? '#27272a' : '#0095f6';
    $('demo-as-student').style.color = isTeacher ? '#d4d4d8' : '#ffffff';
    $('demo-as-teacher').style.background = isTeacher ? '#0095f6' : '#27272a';
    $('demo-as-teacher').style.color = isTeacher ? '#ffffff' : '#d4d4d8';

    $('header-user-badge').textContent = isTeacher ? '선생님' : demo.student.name;
    $('btn-open-admin').classList.toggle('hidden', !isTeacher);
    $('notices-teacher-bar').classList.toggle('hidden', !isTeacher);
    $('tab-dm-label').textContent = isTeacher ? '1:1 대화' : '선생님 1:1';

    if (isTeacher) {
      clearInterval(demo.cooldownTimer);
      demo.cooldownUntil = 0;
      $('group-cooldown-badge').classList.add('hidden');
      $('btn-group-send').classList.toggle('hidden', $('input-group-msg').value.trim().length === 0);
      demo.dmActiveStudent = null;
      $('dm-inbox-view').classList.remove('hidden');
      $('dm-room-view').classList.add('hidden');
      $('btn-dm-back').classList.add('hidden');
      $('header-title').textContent = '우리 반 톡';
    } else {
      demo.dmActiveStudent = demo.student;
      $('dm-inbox-view').classList.add('hidden');
      $('dm-room-view').classList.remove('hidden');
      $('btn-dm-back').classList.add('hidden');
      $('header-title').textContent = '우리 반 톡';
    }

    renderAll();
  }

  function renderMessages(room, list, containerId) {
    const wrap = $(containerId);
    const colors = [
      ['#e0f2fe', '#0369a1'], ['#dcfce7', '#15803d'], ['#fef3c7', '#b45309'], ['#fce7f3', '#be185d']
    ];
    let html = `<div class="date-divider">2026년 12월 7일 월요일</div>`;
    list.forEach((m, idx) => {
      const prev = list[idx - 1];
      const next = list[idx + 1];
      const isMine =
        (demo.role === 'teacher' && m.senderRole === 'teacher') ||
        (demo.role === 'student' && m.senderId === demo.student.id);
      const samePrev = prev && prev.senderId === m.senderId && Math.abs(m.createdAt - prev.createdAt) < 60000;
      const sameNext = next && next.senderId === m.senderId && Math.abs(next.createdAt - m.createdAt) < 60000;
      const grp = samePrev && sameNext ? 'group-mid' : !samePrev && sameNext ? 'group-top' : samePrev && !sameNext ? 'group-bot' : '';
      const [bg, fg] = colors[idx % colors.length];
      const avatar = !isMine
        ? `<div class="msg-avatar-col">${!sameNext ? (m.senderRole === 'teacher' ? '<div class="avatar teacher">선</div>' : `<div class="avatar" style="background:${bg};color:${fg};">${esc(m.senderName.slice(-2))}</div>`) : ''}</div>`
        : '';
      const replyHtml = m.replyTo
        ? `<div class="msg-reply-quote"><span class="msg-reply-who">${esc(m.replyTo.senderName)}에게 답장</span><span class="msg-reply-text">${esc(m.replyTo.preview)}</span></div>`
        : '';
      const body = m.stickerId && stickersMap[m.stickerId]
        ? `<img class="msg-sticker" src="${stickersMap[m.stickerId].dataUrl}" alt="${esc(stickersMap[m.stickerId].label)}">`
        : `<div class="msg-bubble">${esc(m.text)}</div>`;
      html += `
        <div class="msg-row ${isMine ? 'mine' : 'other'} ${m.senderRole === 'teacher' ? 'is-teacher' : ''} ${samePrev ? 'grouped' : ''} ${grp}" data-mid="${m.id}">
          ${avatar}
          <div class="msg-col">
            ${!isMine && !samePrev ? `<div class="msg-sender">${esc(m.senderName)}${m.senderRole === 'teacher' ? '<span class="teacher-tag">선생님</span>' : ''}</div>` : ''}
            ${replyHtml}
            <div class="msg-bubble-line">
              ${body}
              ${!sameNext ? `<span class="msg-time">${fmtHM(m.createdAt)}</span>` : ''}
            </div>
          </div>
        </div>`;
    });
    wrap.innerHTML = html;

    wrap.querySelectorAll('.msg-bubble, .msg-sticker').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.closest('.msg-row').dataset.mid;
        const msg = list.find((x) => x.id === id);
        if (!msg) return;
        $('msg-action-preview').textContent = `${msg.senderName}: ${msg.stickerId ? '(이모티콘)' : msg.text}`;
        const box = $('msg-action-buttons');
        box.innerHTML = '';
        const add = (label, fn, danger = false) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `sheet-action-btn ${danger ? 'danger' : ''}`;
          b.textContent = label;
          b.onclick = () => { $('msg-action-sheet').classList.add('hidden'); fn(); };
          box.appendChild(b);
        };
        add('답장하기', () => {
          const r = { id: msg.id, senderName: msg.senderName, preview: msg.stickerId ? '(이모티콘)' : msg.text };
          if (room === 'group') demo.groupReply = r; else demo.dmReply = r;
          $(`${room}-reply-target`).textContent = `${msg.senderName}에게 답장`;
          $(`${room}-reply-preview`).textContent = r.preview;
          $(`${room}-reply-bar`).classList.remove('hidden');
        });
        if (demo.role === 'teacher') {
          add('메시지 삭제 (선생님 전용)', () => {
            const idx = list.findIndex((x) => x.id === msg.id);
            if (idx >= 0) list.splice(idx, 1);
            renderAll();
            showToast('예시 화면에서 메시지를 삭제했어요.');
          }, true);
        }
        $('msg-action-sheet').classList.remove('hidden');
      });
    });
  }

  function renderNotices() {
    $('notices-list').innerHTML = demo.notices
      .map((n) => {
        const checkMap = demo.noticeChecks[n.id] || {};
        const checkedCount = Object.keys(checkMap).length;
        const myChecked = Boolean(checkMap[demo.student.id]);
        const pct = Math.round((checkedCount / sampleStudents.length) * 100);
        return `
          <article class="notice-card ${n.pinned ? 'pinned' : ''}">
            <div class="notice-meta">
              <div class="notice-meta-left">
                ${n.pinned ? '<span class="pin-badge">고정</span>' : ''}
                <span>${esc(n.authorName)} · 12/7 ${fmtHM(n.createdAt)}</span>
              </div>
            </div>
            <h3 class="notice-title">${esc(n.title)}</h3>
            <p class="notice-content">${esc(n.content)}</p>
            ${n.images.length ? `<div class="notice-images single">${n.images.map((im) => `<img src="${im.url}" alt="${esc(im.name)}" data-lb="${im.url}">`).join('')}</div>` : ''}
            ${(n.pdfs.length || n.links.length) ? `<div class="notice-attachments">
              ${n.pdfs.map((p) => `<a class="attach-card" href="javascript:void(0)" data-demo-pdf="${esc(p.name)}"><span class="attach-icon pdf">PDF</span><div class="attach-info"><div class="attach-name">${esc(p.name)}</div><div class="attach-sub">1.2MB</div></div><span class="attach-open">열기</span></a>`).join('')}
              ${n.links.map((l) => `<a class="attach-card" href="${l.url}" target="_blank" rel="noopener noreferrer"><span class="attach-icon">LINK</span><div class="attach-info"><div class="attach-name">${esc(l.title)}</div><div class="attach-sub">${esc(l.url)}</div></div><span class="attach-open">이동</span></a>`).join('')}
            </div>` : ''}
            <div class="notice-footer">
              ${
                demo.role === 'student'
                  ? myChecked
                    ? `<div class="notice-checked-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span>확인 완료 (취소 불가)</span></div>`
                    : `<button type="button" class="btn-check-notice" data-demo-check="${n.id}">확인했어요</button>`
                  : `<div class="teacher-check-summary"><div class="check-progress-wrap"><span class="check-progress-text">확인 ${checkedCount} / ${sampleStudents.length}명</span><div class="check-progress-bar"><div class="check-progress-fill" style="width:${pct}%"></div></div></div><button type="button" class="btn-outline-sm" data-demo-view-checks="${n.id}">명단 보기</button></div>`
              }
            </div>
          </article>`;
      })
      .join('');

    $('notices-list').querySelectorAll('[data-lb]').forEach((img) => {
      img.onclick = () => { $('lightbox-img').src = img.dataset.lb; $('image-lightbox').classList.remove('hidden'); };
    });
    $('notices-list').querySelectorAll('[data-demo-pdf]').forEach((a) => {
      a.onclick = () => showToast(`예시 PDF '${a.dataset.demoPdf}' 파일입니다. 실제 연결 시 바로 열립니다.`);
    });
    $('notices-list').querySelectorAll('[data-demo-check]').forEach((b) => {
      b.onclick = () => {
        demo.noticeChecks[b.dataset.demoCheck][demo.student.id] = { name: demo.student.name, checkedAt: Date.now() };
        renderNotices();
        $('badge-notices').classList.add('hidden');
        showToast('공지 확인이 기록되었어요! (취소 불가)');
      };
    });
    $('notices-list').querySelectorAll('[data-demo-view-checks]').forEach((b) => {
      b.onclick = () => {
        const nid = b.dataset.demoViewChecks;
        const map = demo.noticeChecks[nid] || {};
        const done = sampleStudents.filter((s) => map[s.id]);
        const miss = sampleStudents.filter((s) => !map[s.id]);
        $('checks-sheet-title').textContent = `확인 현황 (${done.length}/${sampleStudents.length}명)`;
        $('checks-sheet-body').innerHTML = `
          <div class="check-group-title">아직 안 본 학생 (${miss.length}명)</div>
          <div class="check-name-grid">${miss.map((s) => `<span class="name-chip missing">${esc(s.name)}</span>`).join('')}</div>
          <div class="check-group-title">확인 완료 (${done.length}명)</div>
          <div class="check-name-grid">${done.map((s) => `<span class="name-chip done">${esc(s.name)}</span>`).join('')}</div>`;
        $('notice-checks-sheet').classList.remove('hidden');
      };
    });
  }

  function renderInbox() {
    if (demo.role !== 'teacher') return;
    const rows = sampleStudents.slice().sort((a, b) => {
      const ua = demo.unreadForTeacher[a.id] ? 1 : 0;
      const ub = demo.unreadForTeacher[b.id] ? 1 : 0;
      if (ua !== ub) return ub - ua;
      const la = (demo.dmMap[a.id] || []).slice(-1)[0]?.createdAt || 0;
      const lb = (demo.dmMap[b.id] || []).slice(-1)[0]?.createdAt || 0;
      return lb - la;
    });
    $('dm-inbox-list').innerHTML = rows
      .map((s, i) => {
        const last = (demo.dmMap[s.id] || []).slice(-1)[0];
        const unread = Boolean(demo.unreadForTeacher[s.id]);
        return `
          <button type="button" class="dm-inbox-row ${unread ? 'unread' : ''}" data-sid="${s.id}">
            <div class="avatar lg" style="background:#f1f5f9;color:#334155;">${esc(s.name.slice(-2))}</div>
            <div class="dm-inbox-main">
              <div class="dm-inbox-top">
                <span class="dm-inbox-name">${esc(s.name)}</span>
                <span class="dm-inbox-time">${last ? fmtHM(last.createdAt) : ''}</span>
              </div>
              <div class="dm-inbox-preview">${last ? esc(last.text || '(이모티콘)') : '아직 대화가 없어요 · 탭해서 먼저 보내기'}</div>
            </div>
            ${unread ? '<span class="unread-dot"></span>' : ''}
          </button>`;
      })
      .join('');

    $('dm-inbox-list').querySelectorAll('.dm-inbox-row').forEach((row) => {
      row.onclick = () => {
        const stu = sampleStudents.find((s) => s.id === row.dataset.sid);
        if (!stu) return;
        demo.dmActiveStudent = stu;
        demo.unreadForTeacher[stu.id] = false;
        $('dm-inbox-view').classList.add('hidden');
        $('dm-room-view').classList.remove('hidden');
        $('btn-dm-back').classList.remove('hidden');
        $('header-title').textContent = stu.name;
        renderAll();
      };
    });
  }

  function renderAdminDemo() {
    $('admin-student-count').textContent = String(sampleStudents.length);
    $('admin-student-list').innerHTML = sampleStudents
      .slice(0, 8)
      .map((s) => `
        <div class="student-item">
          <div class="student-item-top">
            <div class="student-info">
              <span class="student-name">${esc(s.name)}</span>
              <span class="student-pin">PIN ${s.pin}</span>
              <span class="status-tag ${s.boundUid ? 'bound' : 'unbound'}">${s.boundUid ? '기기 연결됨' : '미연결'}</span>
            </div>
          </div>
          <div class="student-actions">
            ${s.boundUid ? '<button type="button" class="mini-btn">기기 잠금 해제</button>' : ''}
            <button type="button" class="mini-btn">PIN 변경</button>
            <button type="button" class="mini-btn">채팅 제한</button>
          </div>
        </div>`).join('') + `<div class="help-text" style="text-align:center;padding:8px;">외 ${sampleStudents.length - 8}명 (예시 목록)</div>`;
    $('admin-sticker-count').textContent = String(stickers.length);
    $('admin-sticker-grid').innerHTML = stickers
      .map((s) => `<div class="admin-sticker-card"><img src="${s.dataUrl}" alt="${esc(s.label)}"><span>${esc(s.label)}</span></div>`)
      .join('');
    $('custom-badword-chips').innerHTML = `<span class="word-chip">예시금칙어</span>`;
    $('custom-allowword-chips').innerHTML = `<span class="word-chip">시바견</span>`;
    $('admin-filter-logs').innerHTML = `<div class="help-text">차단 기록이 이곳에 표시됩니다.</div>`;
  }

  function renderStickers(room) {
    const drawer = $(`${room}-sticker-drawer`);
    drawer.innerHTML = stickers
      .map((s) => `<button type="button" class="sticker-btn" data-st="${s.id}"><img src="${s.dataUrl}" alt="${esc(s.label)}"><span>${esc(s.label)}</span></button>`)
      .join('');
    drawer.querySelectorAll('.sticker-btn').forEach((btn) => {
      btn.onclick = () => {
        sendDemoMessage(room, '', btn.dataset.st);
        drawer.classList.add('hidden');
        $(`btn-${room}-sticker`).classList.remove('active');
      };
    });
  }

  function startCooldown() {
    if (demo.role === 'teacher') return;
    demo.cooldownUntil = Date.now() + 10000;
    clearInterval(demo.cooldownTimer);
    const tick = () => {
      const left = demo.cooldownUntil - Date.now();
      if (demo.role === 'teacher' || left <= 0) {
        clearInterval(demo.cooldownTimer);
        demo.cooldownUntil = 0;
        $('group-cooldown-badge').classList.add('hidden');
        $('btn-group-send').classList.toggle('hidden', $('input-group-msg').value.trim().length === 0);
      } else {
        $('group-cooldown-badge').textContent = `${Math.ceil(left / 1000)}초`;
        $('group-cooldown-badge').classList.remove('hidden');
        $('btn-group-send').classList.add('hidden');
      }
    };
    tick();
    demo.cooldownTimer = setInterval(tick, 250);
  }

  function sendDemoMessage(room, text, stickerId = '') {
    if (room === 'group' && demo.role === 'student' && Date.now() < demo.cooldownUntil) {
      showToast(`${Math.ceil((demo.cooldownUntil - Date.now()) / 1000)}초 뒤에 다시 보낼 수 있어요.`);
      return;
    }
    if (text && demo.role === 'student') {
      const check = checkProfanity(text);
      if (check.blocked) {
        showToast('부적절한 표현이 포함되어 있어 차단되었어요. 바른 말을 사용해 주세요.');
        return;
      }
    }
    const msg = {
      id: `m_${Date.now()}`,
      senderId: demo.role === 'teacher' ? 'teacher' : demo.student.id,
      senderName: demo.role === 'teacher' ? '선생님' : demo.student.name,
      senderRole: demo.role,
      text,
      stickerId,
      replyTo: room === 'group' ? demo.groupReply : demo.dmReply,
      createdAt: Date.now()
    };
    if (room === 'group') {
      demo.groupMessages.push(msg);
      demo.groupReply = null;
      $('group-reply-bar').classList.add('hidden');
      if (demo.role === 'student') startCooldown();
    } else if (demo.dmActiveStudent) {
      const sid = demo.dmActiveStudent.id;
      demo.dmMap[sid] = demo.dmMap[sid] || [];
      demo.dmMap[sid].push(msg);
      demo.dmReply = null;
      $('dm-reply-bar').classList.add('hidden');
    }
    renderAll();
    const sc = $(`${room}-messages-wrap`);
    if (sc) sc.scrollTop = sc.scrollHeight;
  }

  function renderAll() {
    renderMessages('group', demo.groupMessages, 'group-messages');
    renderNotices();
    renderInbox();
    if (demo.dmActiveStudent) {
      renderMessages('dm', demo.dmMap[demo.dmActiveStudent.id] || [], 'dm-messages');
    }
    $('badge-notices').classList.toggle('hidden', !(demo.role === 'student' && !demo.noticeChecks.n1[demo.student.id]));
    $('badge-dm').classList.toggle('hidden', !(demo.role === 'teacher' && Object.values(demo.unreadForTeacher).some(Boolean)));
  }

  // 데모 전용 이벤트 재연결 (클론으로 기존 리스너 충돌 방지)
  const rebindForm = (room) => {
    const oldForm = $(`form-${room}-send`);
    const form = oldForm.cloneNode(true);
    oldForm.replaceWith(form);
    const input = $(`input-${room}-msg`);
    const sendBtn = $(`btn-${room}-send`);
    const stickerBtn = $(`btn-${room}-sticker`);
    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 104)}px`;
      const cooling = room === 'group' && demo.role === 'student' && Date.now() < demo.cooldownUntil;
      sendBtn.classList.toggle('hidden', input.value.trim().length === 0 || cooling);
    });
    input.addEventListener('keydown', (e) => {
      const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isMobileDevice) return;
      if (e.key === 'Enter' && !e.isComposing) {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const start = input.selectionStart;
          const end = input.selectionEnd;
          input.value = input.value.slice(0, start) + '\n' + input.value.slice(end);
          input.selectionStart = input.selectionEnd = start + 1;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (!e.shiftKey) {
          e.preventDefault();
          if (input.value.trim()) form.requestSubmit();
        }
      }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      input.value = '';
      input.style.height = 'auto';
      sendBtn.classList.add('hidden');
      sendDemoMessage(room, v);
    });
    stickerBtn.addEventListener('click', () => {
      const drawer = $(`${room}-sticker-drawer`);
      const willOpen = drawer.classList.contains('hidden');
      drawer.classList.toggle('hidden', !willOpen);
      stickerBtn.classList.toggle('active', willOpen);
      if (willOpen) renderStickers(room);
    });
  };
  rebindForm('group');
  rebindForm('dm');

  $('demo-as-student').onclick = () => setRole('student');
  $('demo-as-teacher').onclick = () => setRole('teacher');
  $('btn-open-admin').onclick = () => { renderAdminDemo(); $('admin-modal').classList.remove('hidden'); };
  $('btn-dm-back').onclick = () => {
    demo.dmActiveStudent = null;
    $('dm-room-view').classList.add('hidden');
    $('dm-inbox-view').classList.remove('hidden');
    $('btn-dm-back').classList.add('hidden');
    $('header-title').textContent = '우리 반 톡';
  };
  $('btn-logout').onclick = () => showToast('예시 화면 체험 중입니다. 상단에서 학생/선생님 화면을 전환해 보세요!');
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTimeout(() => renderAll(), 10));
  });

  setRole('student');
}
