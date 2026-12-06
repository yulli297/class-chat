/**
 * 새 Firebase 프로젝트를 만든 뒤, 콘솔의 웹 앱 설정값(firebaseConfig)을
 * 아래에 그대로 붙여넣어 주세요.
 *
 * 자세한 방법은 같은 폴더의 SETUP_GUIDE.md를 참고하세요.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyCsYQNiFketc9g21Qw5O0YHyeyDMmBaUHo",
  authDomain: "artgallery-aa582.firebaseapp.com",
  databaseURL: "https://artgallery-aa582-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "artgallery-aa582",
  storageBucket: "artgallery-aa582.firebasestorage.app",
  messagingSenderId: "962117333315",
  appId: "1:962117333315:web:5d0243cbd2584c6af8fff6"
};

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.databaseURL &&
    firebaseConfig.projectId &&
    !firebaseConfig.apiKey.includes("여기에_") &&
    !firebaseConfig.databaseURL.includes("여기에_") &&
    !firebaseConfig.projectId.includes("여기에_")
  );
}
