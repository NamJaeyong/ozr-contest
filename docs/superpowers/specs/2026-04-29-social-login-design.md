# Social Login Design — OZR OOTD Contest

**Date:** 2026-04-29  
**Stack:** React 18 + Vite + Tailwind + Supabase

---

## 1. 목표

- 업로드(사진 제출)와 투표 행위에 Google 로그인을 강제
- 갤러리/홈 열람은 비로그인 허용
- 중복 투표를 DB 레벨(RLS + UNIQUE 제약)에서 차단
- 추가 라이브러리 없이 Supabase Auth만으로 구현

---

## 2. 아키텍처

### 인증 흐름

```
[사용자] → 투표 또는 업로드 버튼 클릭
    → 비로그인? → supabase.auth.signInWithOAuth({ provider: 'google' })
    → Google OAuth 페이지로 리디렉트 (redirect 방식)
    → 성공 → 앱으로 복귀, Supabase가 세션을 localStorage에 자동 저장
    → onAuthStateChange 이벤트 발생 → user 상태 갱신
    → 원래 동작(투표/업로드) 수행
```

### 세션 초기화

앱 마운트 시 `supabase.auth.getSession()`으로 기존 세션 복원.  
`supabase.auth.onAuthStateChange()`로 로그인/로그아웃 상태를 반응형으로 감지.  
`user` 상태는 `OOTDContest` 최상위 컴포넌트에서 단일 진실 공급원으로 보유.

---

## 3. UI 변경

### 네비게이션 바

- 로그인 상태: 프로필 사진(구글 아바타) + 로그아웃 버튼 표시
- 비로그인 상태: "로그인" 버튼 표시 (기존 UPLOAD 버튼 왼쪽)

### 투표 버튼

- 비로그인 → 클릭 시 구글 로그인 팝업 트리거 (투표 자체는 로그인 후 자동 수행하지 않음 — 사용자가 다시 클릭)
- 로그인 → 기존과 동일하게 동작

### 업로드 버튼 / 모달

- 비로그인 → UPLOAD 버튼 클릭 시 로그인 팝업 먼저 트리거
- 로그인 → 기존 업로드 모달 정상 표시

---

## 4. DB 변경

### votes 테이블

```sql
-- voter_id(text) 제거, user_id(uuid) 추가
ALTER TABLE votes DROP COLUMN voter_id;
ALTER TABLE votes ADD COLUMN user_id uuid REFERENCES auth.users(id) NOT NULL;

-- 중복 투표 방지
ALTER TABLE votes ADD CONSTRAINT votes_post_user_unique UNIQUE (post_id, user_id);
```

### posts 테이블

```sql
-- 업로더 식별용 (optional, 향후 "내 게시물" 기능 확장 대비)
ALTER TABLE posts ADD COLUMN user_id uuid REFERENCES auth.users(id);
```

### RLS 정책

```sql
-- votes: 본인 user_id로만 INSERT/DELETE 허용
CREATE POLICY "insert own vote" ON votes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "delete own vote" ON votes FOR DELETE
  USING (auth.uid() = user_id);

-- votes: 전체 SELECT 허용 (집계용)
CREATE POLICY "read votes" ON votes FOR SELECT USING (true);
```

---

## 5. 코드 변경

### src/lib/supabase.js (기존)

변경 없음 — 기존 클라이언트 그대로 사용.

### OOTDContest 컴포넌트

**추가 상태:**
```js
const [user, setUser] = useState(null);
```

**초기화 (useEffect):**
```js
supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
  setUser(session?.user ?? null);
});
return () => listener.subscription.unsubscribe();
```

**로그인 함수:**
```js
const handleLogin = () =>
  supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
const handleLogout = () => supabase.auth.signOut();
```

**투표 변경점:**
- `voter_id: getVoterId()` → `user_id: user.id`
- `votesRes` 쿼리: `.eq('voter_id', voterId)` → `.eq('user_id', user.id)`
- 투표 버튼 클릭 시 `!user`이면 `handleLogin()` 호출

**업로드 변경점:**
- `posts.insert` 시 `user_id: user.id` 추가
- UPLOAD 버튼 / 모달 열기 시 `!user`이면 `handleLogin()` 호출

**`getVoterId()` 함수:** 제거 (더 이상 불필요)

---

## 6. 에러 처리

| 시나리오 | 처리 |
|---|---|
| 로그인 중 뒤로가기 | 앱으로 복귀, 세션 없음, 아무 동작 없음 |
| 로그인 취소 | OAuth 페이지에서 취소 → 앱으로 복귀, 세션 없음 |
| 중복 투표 (23505) | 기존 코드가 이미 처리 중 — 유지 |
| 네트워크 오류 | 기존 낙관적 업데이트 롤백 로직 — 유지 |

---

## 7. 외부 설정 (Supabase 대시보드)

1. Supabase 대시보드 → Authentication → Providers → Google 활성화
2. Google Cloud Console에서 OAuth 2.0 클라이언트 ID 생성
3. 허용된 리디렉션 URI: `https://<project-ref>.supabase.co/auth/v1/callback`
4. Client ID / Secret을 Supabase에 입력

---

## 8. 범위 외 (이번 구현에 포함하지 않음)

- Kakao / Naver 등 추가 provider
- "내가 올린 게시물" 필터 기능
- 프로필 페이지
- 이메일/비밀번호 로그인
