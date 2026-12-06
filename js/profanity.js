/**
 * 학급 채팅용 한국어 욕설·부적절 단어 자동 차단 엔진
 * - 공백, 특수문자, 숫자 끼워넣기, 반복 글자, 초성 우회까지 탐지
 * - 정상 단어 오탐지를 줄이기 위한 예외 단어(화이트리스트) 지원
 * - 선생님이 앱에서 추가한 금칙어·예외 단어 실시간 반영
 */

const BASE_BAD_WORDS = [
  '시발', '씨발', '시이발', '씨이발', '시팔', '씨팔', '씨바', '시바', '씹', '슈발', '쉬발', '시밸', '씨밸',
  '병신', '븅신', '빙신', '병딱', '등신', '머저리', '찐따', '장애인새끼',
  '지랄', '지이랄', '지럴', '옘병', '염병', '개지랄',
  '개새끼', '개세끼', '개색기', '개색히', '개새키', '새끼', '세끼', '색기', '색히',
  '존나', '존만', '존나게', '졸라', '조낸', '좆', '좇', '자지', '보지', '섹스', '야동',
  '미친놈', '미친년', '미친새끼', '미친색기', '미친련', '미친넘',
  '개년', '개놈', '걸레년', '창녀', '썅년', '썅놈', '썅', '쌍년', '쌍놈', '호로', '후레자식',
  '느금마', '느금', '니애미', '니엄마', '니애비', '니미', '엠창', '애미', '애비', '패드립',
  '닥쳐', '닥치라', '아가리', '주둥이', '뒤져', '뒤져라', '뒈져', '뒈져라', '꺼져', '꺼져라',
  '죽어라', '자살해', '개소리', '헛소리', '뻐큐', '엿먹어', '엿처먹', '엿이나',
  '쓰레기새끼', '인성쓰레기', '대가리', '개돼지', '한남', '한녀', '틀딱', '급식충',
  'fuck', 'fucking', 'shit', 'bitch', 'asshole', 'bastard', 'dick', 'pussy', 'stfu', 'wtf'
];

const BASE_CHOSEONG_BAD = [
  'ㅅㅂ', 'ㅆㅂ', 'ㅅㅍ', 'ㅆㅍ', 'ㅂㅅ', 'ㅈㄹ', 'ㅈㄴ', 'ㅁㅊ', 'ㄱㅅㄲ',
  'ㄴㄱㅁ', 'ㅇㅁ', 'ㅇㅊ', 'ㄲㅈ', 'ㄷㅊ', 'ㅅㄲ', 'ㅈ같', 'ㅅㅂ놈', 'ㅅㅂ년'
];

const BASE_ALLOW_WORDS = [
  '시발점', '시바견', '수박', '병신년', '개학', '개수', '개선', '개발', '개인', '개별',
  '개최', '개막', '개념', '개정', '개방', '개시', '개성', '개구리', '개미', '개나리',
  '개울', '개천', '새끼손가락', '새끼고양이', '새끼강아지', '새끼오리', '새끼발가락',
  '조카', '미친듯이', '존중', '존경', '존재', '졸업', '시계', '시반', '보자기', '보지마'
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collapseRepeats(str) {
  return str.replace(/(.)\1+/g, '$1');
}

function stripStretchedVowels(str) {
  // '씨이이이발', '지이이랄'처럼 모음 음절을 2회 이상 길게 늘인 우회 패턴만 정규화 (정상 문장 오탐지 방지)
  return collapseRepeats(str.replace(/([가-힣])[이아어오우으애에]{2,}(?=[가-힣])/g, '$1'));
}

function stripNonLetters(str) {
  // 공백, 숫자, 특수문자, 제로폭 문자 제거 (한글·자모·영문만 유지)
  return str
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[^a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, '');
}

function normalizeChoseongCheck(str) {
  return str
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\s\d.,!?~`@#$%^&*()_\-+=\[\]{};:'"|\\/<>]/g, '');
}

/**
 * 메시지 욕설 검사
 * @param {string} text
 * @param {{ enabled?: boolean, customBadWords?: string[], customAllowWords?: string[] }} options
 * @returns {{ blocked: boolean, matchedWord: string }}
 */
export function checkProfanity(text, options = {}) {
  const { enabled = true, customBadWords = [], customAllowWords = [] } = options;
  if (!enabled || !text || !text.trim()) {
    return { blocked: false, matchedWord: '' };
  }

  // 1. 예외 허용 단어 먼저 마스킹 제거
  const allowWords = [...BASE_ALLOW_WORDS, ...customAllowWords]
    .map((w) => String(w || '').trim().toLowerCase())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  let cleaned = text.toLowerCase();
  for (const allow of allowWords) {
    cleaned = cleaned.replace(new RegExp(escapeRegex(allow), 'gi'), ' ');
  }

  const compact = stripNonLetters(cleaned);
  const collapsed = collapseRepeats(compact);
  const stretched = stripStretchedVowels(compact);
  const choseongCompact = collapseRepeats(normalizeChoseongCheck(cleaned));

  // 2. 커스텀 금칙어 + 기본 금칙어 검사
  const badWords = [...customBadWords, ...BASE_BAD_WORDS]
    .map((w) => stripNonLetters(String(w || '')))
    .filter((w) => w.length >= 2 || (w.length === 1 && customBadWords.includes(w)));

  for (const word of badWords) {
    if (!word) continue;
    // 영문 단어는 단어 경계 또는 4글자 이상 부분 일치 검사
    if (/^[a-z]+$/.test(word)) {
      if (word.length <= 3) {
        const rx = new RegExp(`(^|[^a-z])${escapeRegex(word)}([^a-z]|$)`, 'i');
        if (rx.test(cleaned)) {
          return { blocked: true, matchedWord: word };
        }
      } else if (compact.includes(word) || collapsed.includes(word)) {
        return { blocked: true, matchedWord: word };
      }
      continue;
    }

    const collapsedWord = collapseRepeats(word);
    if (compact.includes(word) || collapsed.includes(collapsedWord) || stretched.includes(collapsedWord)) {
      return { blocked: true, matchedWord: word };
    }
  }

  // 3. 초성 욕설 검사 (예: ㅅㅂ, ㅂㅅ, ㅈㄹ 등)
  for (const cs of BASE_CHOSEONG_BAD) {
    if (choseongCompact.includes(cs)) {
      return { blocked: true, matchedWord: cs };
    }
  }

  return { blocked: false, matchedWord: '' };
}
