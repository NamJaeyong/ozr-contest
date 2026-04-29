# Social Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Google OAuth 로그인을 추가해 업로드와 투표를 로그인 사용자만 할 수 있도록 하고, 중복 투표를 DB 레벨에서 차단한다.

**Architecture:** Supabase Auth의 내장 Google OAuth(redirect 방식)를 사용한다. `user` 상태를 `OOTDContest` 최상위에서 관리하고 `onAuthStateChange`로 동기화한다. votes 테이블의 `voter_id`를 `user_id(auth.users 참조)`로 교체하고 UNIQUE 제약 + RLS로 중복 투표를 차단한다.

**Tech Stack:** React 18, Supabase JS v2, Tailwind CSS, Vite

---

## 파일 변경 맵

| 파일 | 작업 |
|---|---|
| `ootd-contest.jsx` | 수정 — auth 상태 추가, 투표/업로드 로직 수정, UI 변경 |
| Supabase DB | 마이그레이션 — votes/posts 테이블 스키마 + RLS |
| Supabase 대시보드 | 수동 설정 — Google OAuth provider 활성화 |

---

## Task 1: DB 마이그레이션 — votes 테이블 재설계

**Files:**
- Supabase SQL Editor (대시보드) 또는 Supabase MCP 도구

- [ ] **Step 1: 현재 스키마 및 posts_with_votes 뷰 확인**

Supabase SQL Editor에서 실행:
```sql
-- votes 컬럼 확인
SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'votes';

-- posts_with_votes 뷰 정의 확인 (voter_id 참조 여부 체크)
SELECT pg_get_viewdef('posts_with_votes', true);
```

`posts_with_votes` 뷰가 `voter_id`를 직접 참조하면 마이그레이션 전에 뷰도 수정 필요.  
집계만 하는 뷰라면 (`COUNT(*)` 등) 수정 불필요.

- [ ] **Step 2: votes 테이블 voter_id → user_id 교체 마이그레이션 실행**

Supabase SQL Editor에서 아래 SQL 실행:

```sql
-- 기존 voter_id 제거 및 user_id 추가
ALTER TABLE votes DROP COLUMN IF EXISTS voter_id;
ALTER TABLE votes ADD COLUMN user_id uuid REFERENCES auth.users(id) NOT NULL;

-- 중복 투표 방지 UNIQUE 제약
ALTER TABLE votes ADD CONSTRAINT votes_post_user_unique UNIQUE (post_id, user_id);
```

- [ ] **Step 3: posts 테이블에 user_id 추가**

```sql
ALTER TABLE posts ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id);
```

- [ ] **Step 4: RLS 활성화 및 정책 적용**

```sql
-- votes RLS
ALTER TABLE votes ENABLE ROW LEVEL SECURITY;

-- 전체 읽기 허용 (집계용)
CREATE POLICY "read votes" ON votes FOR SELECT USING (true);

-- 본인만 INSERT
CREATE POLICY "insert own vote" ON votes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- 본인만 DELETE
CREATE POLICY "delete own vote" ON votes FOR DELETE
  USING (auth.uid() = user_id);
```

- [ ] **Step 5: 마이그레이션 검증**

```sql
-- UNIQUE 제약 확인
SELECT constraint_name FROM information_schema.table_constraints
WHERE table_name = 'votes' AND constraint_type = 'UNIQUE';

-- RLS 정책 확인
SELECT policyname, cmd FROM pg_policies WHERE tablename = 'votes';
```

기대 결과: `votes_post_user_unique` 제약과 3개 정책(read, insert, delete)이 보여야 함.

---

## Task 2: Supabase 대시보드 — Google OAuth 활성화 (수동)

- [ ] **Step 1: Google Cloud Console에서 OAuth 앱 생성**

1. [console.cloud.google.com](https://console.cloud.google.com) 접속
2. 프로젝트 선택(또는 신규 생성)
3. APIs & Services → Credentials → Create Credentials → OAuth 2.0 Client ID
4. Application type: **Web application**
5. Authorized redirect URIs에 추가:
   ```
   https://pkeflqhumgzdmykvumjq.supabase.co/auth/v1/callback
   ```
6. 생성 후 **Client ID**와 **Client Secret** 복사

- [ ] **Step 2: Supabase 대시보드에 Google 설정 입력**

1. [supabase.com](https://supabase.com) → 프로젝트 `pkeflqhumgzdmykvumjq` 선택
2. Authentication → Providers → Google
3. **Enable** 토글 ON
4. Client ID / Client Secret 입력 (Step 1에서 복사한 값)
5. Save

- [ ] **Step 3: Site URL 설정 확인**

Authentication → URL Configuration:
- Site URL: `http://localhost:5173` (개발) 또는 실제 배포 URL
- Redirect URLs에 `http://localhost:5173` 추가

---

## Task 3: React — auth 상태 추가 및 초기화

**Files:**
- Modify: `ootd-contest.jsx` (상단 상태/useEffect 영역)

- [ ] **Step 1: `user` 상태 추가**

`OOTDContest` 컴포넌트 최상단 상태 선언부에 추가:

```js
const [user, setUser] = useState(null);
```

> **주의:** `getVoterId` 함수 제거는 Task 5에서 init useEffect를 교체할 때 함께 처리한다. Task 3 커밋 시점에는 `getVoterId`가 아직 존재해도 된다.

- [ ] **Step 2: 세션 초기화 useEffect 추가**

기존 `useEffect` (init 함수) 바로 **위에** 새 useEffect 추가:

```js
useEffect(() => {
  supabase.auth.getSession().then(({ data }) => {
    setUser(data.session?.user ?? null);
  });
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    setUser(session?.user ?? null);
  });
  return () => subscription.unsubscribe();
}, []);
```

- [ ] **Step 3: handleLogin / handleLogout 함수 추가**

`handleFileChange` 함수 위에 추가:

```js
const handleLogin = () =>
  supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });

const handleLogout = () => supabase.auth.signOut();
```

- [ ] **Step 4: 개발 서버 실행 후 콘솔 확인**

```bash
npm run dev
```

브라우저 콘솔에 에러 없음 확인. `user`는 아직 null이므로 화면은 동일하게 보여야 함.

- [ ] **Step 5: 커밋**

```bash
git add ootd-contest.jsx
git commit -m "feat: add auth state and session initialization"
```

---

## Task 4: 네비게이션 UI — 로그인/로그아웃 버튼

**Files:**
- Modify: `ootd-contest.jsx` (네비게이션 섹션, 약 257-274 라인)

- [ ] **Step 1: 데스크탑 네비게이션에 로그인/로그아웃 버튼 추가**

현재 UPLOAD 버튼:
```jsx
<button
  onClick={() => setShowUploadModal(true)}
  className="bg-black text-lime-300 px-3 py-2 sm:px-5 sm:py-2.5 font-mono text-xs sm:text-sm font-bold hover:bg-lime-300 hover:text-black transition-all border border-black flex items-center gap-1.5 sm:gap-2"
>
  <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
  <span className="hidden sm:inline">UPLOAD</span>
  <span className="sm:hidden">+</span>
</button>
```

아래처럼 교체 (로그인 상태에 따라 아바타+로그아웃 또는 LOGIN 버튼 추가):

```jsx
<div className="flex items-center gap-2 sm:gap-3">
  {user ? (
    <>
      <img
        src={user.user_metadata?.avatar_url}
        alt="profile"
        className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-black object-cover"
      />
      <button
        onClick={handleLogout}
        className="font-mono text-xs text-stone-600 hover:text-black hidden sm:block"
      >
        LOGOUT
      </button>
    </>
  ) : (
    <button
      onClick={handleLogin}
      className="font-mono text-xs sm:text-sm font-bold border border-black px-3 py-2 hover:bg-black hover:text-lime-300 transition-all"
    >
      LOGIN
    </button>
  )}
  <button
    onClick={() => user ? setShowUploadModal(true) : handleLogin()}
    className="bg-black text-lime-300 px-3 py-2 sm:px-5 sm:py-2.5 font-mono text-xs sm:text-sm font-bold hover:bg-lime-300 hover:text-black transition-all border border-black flex items-center gap-1.5 sm:gap-2"
  >
    <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
    <span className="hidden sm:inline">UPLOAD</span>
    <span className="sm:hidden">+</span>
  </button>
</div>
```

- [ ] **Step 2: 브라우저에서 네비게이션 확인**

- 비로그인 상태: LOGIN 버튼 + UPLOAD 버튼 표시
- LOGIN 버튼 클릭 → Google OAuth 페이지로 이동 확인
- 로그인 완료 후 복귀: 구글 아바타 + LOGOUT 버튼 표시

- [ ] **Step 3: 커밋**

```bash
git add ootd-contest.jsx
git commit -m "feat: add login/logout UI to navigation"
```

---

## Task 5: 투표 로직 — auth 기반으로 교체

**Files:**
- Modify: `ootd-contest.jsx` (`handleVote` 함수 및 초기화 `useEffect`)

- [ ] **Step 1: `getVoterId` 함수 제거 및 init useEffect 교체**

`ootd-contest.jsx` 파일 상단에서 아래 코드 전체 삭제:
```js
const getVoterId = () => {
  let id = localStorage.getItem('ozr_voter_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('ozr_voter_id', id);
  }
  return id;
};
```

그런 다음 init useEffect 전체를 아래로 교체 (voter_id → user_id, fetchPosts + user를 의존성에 추가):

init useEffect 전체 최종 형태:
```js
useEffect(() => {
  const init = async () => {
    try {
      const [postsData, votesRes] = await Promise.all([
        fetchPosts(),
        user
          ? supabase.from('votes').select('post_id').eq('user_id', user.id)
          : { data: [], error: null },
      ]);
      if (votesRes.error) throw votesRes.error;
      setPosts(postsData);
      setVotedPosts(new Set((votesRes.data || []).map(v => v.post_id)));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };
  init();
}, [fetchPosts, user]);
```

- [ ] **Step 2: handleVote 함수 수정**

기존:
```js
const handleVote = async (id) => {
  const voterId = getVoterId();
  const isVoted = votedPosts.has(id);
  ...
  if (isVoted) {
    const { error } = await supabase.from('votes').delete()
      .eq('post_id', id).eq('voter_id', voterId);
  } else {
    const { error } = await supabase.from('votes')
      .insert({ post_id: id, voter_id: voterId });
  }
```

아래처럼 교체:
```js
const handleVote = async (id) => {
  if (!user) {
    handleLogin();
    return;
  }
  const isVoted = votedPosts.has(id);
  const delta = isVoted ? -1 : 1;

  // 낙관적 업데이트
  setVotedPosts(prev => {
    const next = new Set(prev);
    isVoted ? next.delete(id) : next.add(id);
    return next;
  });
  setPosts(prev => prev.map(p => p.id === id ? { ...p, vote_count: (p.vote_count || 0) + delta } : p));
  setSelectedPost(prev => prev?.id === id ? { ...prev, vote_count: (prev.vote_count || 0) + delta } : prev);

  try {
    if (isVoted) {
      const { error } = await supabase.from('votes').delete()
        .eq('post_id', id).eq('user_id', user.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('votes')
        .insert({ post_id: id, user_id: user.id });
      if (error && error.code !== '23505') throw error;
    }
  } catch (err) {
    // 낙관적 업데이트 롤백
    setVotedPosts(prev => {
      const next = new Set(prev);
      isVoted ? next.add(id) : next.delete(id);
      return next;
    });
    setPosts(prev => prev.map(p => p.id === id ? { ...p, vote_count: (p.vote_count || 0) - delta } : p));
    setSelectedPost(prev => prev?.id === id ? { ...prev, vote_count: (prev.vote_count || 0) - delta } : prev);
    console.error('투표 오류:', err.message);
  }
};
```

- [ ] **Step 3: 브라우저에서 투표 테스트**

1. 비로그인 상태에서 하트 클릭 → Google 로그인 페이지로 이동 확인
2. 로그인 후 복귀 → 하트 클릭 → votes 테이블에 `user_id` 기록 확인 (Supabase Table Editor)
3. 같은 게시물 다시 클릭 → 투표 취소 확인
4. Supabase Table Editor에서 동일 `(post_id, user_id)` 중복 INSERT 시 에러 확인

- [ ] **Step 4: 커밋**

```bash
git add ootd-contest.jsx
git commit -m "feat: gate voting behind auth, use user_id for votes"
```

---

## Task 6: 업로드 로직 — user_id 추가 및 auth 게이트

**Files:**
- Modify: `ootd-contest.jsx` (`handleUpload` 함수)

- [ ] **Step 1: handleUpload에 auth 체크 및 user_id 추가**

기존 `handleUpload` 함수 시작 부분:
```js
const handleUpload = async () => {
  if (!uploadFile || !uploadName.trim() || !uploadDept.trim()) {
    setUploadError('이름, 학과, 사진은 필수입니다.');
    return;
  }
```

아래처럼 교체:
```js
const handleUpload = async () => {
  if (!user) {
    handleLogin();
    return;
  }
  if (!uploadFile || !uploadName.trim() || !uploadDept.trim()) {
    setUploadError('이름, 학과, 사진은 필수입니다.');
    return;
  }
```

기존 posts insert:
```js
const { error: insertErr } = await supabase.from('posts').insert({
  name: uploadName.trim(),
  dept: uploadDept.trim(),
  style: uploadStyle.trim() || '기타',
  comment: uploadComment.trim(),
  image_url: urlData.publicUrl,
});
```

아래처럼 교체:
```js
const { error: insertErr } = await supabase.from('posts').insert({
  name: uploadName.trim(),
  dept: uploadDept.trim(),
  style: uploadStyle.trim() || '기타',
  comment: uploadComment.trim(),
  image_url: urlData.publicUrl,
  user_id: user.id,
});
```

- [ ] **Step 2: 브라우저에서 업로드 테스트**

1. 비로그인 → UPLOAD 버튼 클릭 → 로그인 페이지로 이동 확인
2. 로그인 후 → 업로드 모달 정상 표시 확인
3. 사진 업로드 완료 → Supabase Table Editor posts 테이블에서 `user_id` 컬럼에 값이 채워짐 확인

- [ ] **Step 3: 커밋**

```bash
git add ootd-contest.jsx
git commit -m "feat: add user_id to posts on upload, gate upload behind auth"
```

---

## Task 7: 최종 검증

- [ ] **Step 1: 전체 흐름 E2E 테스트**

다음 시나리오를 순서대로 확인:

| 시나리오 | 기대 동작 |
|---|---|
| 비로그인 → 갤러리 열람 | 정상 표시 |
| 비로그인 → 하트 클릭 | Google 로그인 리디렉트 |
| 비로그인 → UPLOAD 클릭 | Google 로그인 리디렉트 |
| 로그인 완료 후 복귀 | 네비에 아바타 표시 |
| 로그인 → 하트 클릭 | 투표 등록, 하트 활성화 |
| 같은 하트 재클릭 | 투표 취소, 하트 비활성화 |
| 로그인 → UPLOAD 클릭 | 업로드 모달 표시 |
| 업로드 완료 | 갤러리에 신규 게시물 표시 |
| LOGOUT 클릭 | 아바타 → LOGIN 버튼으로 변경 |

- [ ] **Step 2: 빌드 확인**

```bash
npm run build
```

기대 결과: 에러 없이 `dist/` 생성.

- [ ] **Step 3: 최종 커밋**

```bash
git add -A
git commit -m "feat: complete Google social login implementation"
```
