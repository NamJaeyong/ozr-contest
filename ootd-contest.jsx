import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Heart, Upload, Trophy, Sparkles, X, Camera, TrendingUp, Award, Loader2 } from 'lucide-react';
import { supabase } from './src/lib/supabase';

const getVoterId = () => {
  let id = localStorage.getItem('ozr_voter_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('ozr_voter_id', id);
  }
  return id;
};

export default function OOTDContest() {
  const [view, setView] = useState('home');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [selectedPost, setSelectedPost] = useState(null);
  const [votedPosts, setVotedPosts] = useState(new Set());
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // 업로드 폼 상태
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadPreview, setUploadPreview] = useState(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadDept, setUploadDept] = useState('');
  const [uploadStyle, setUploadStyle] = useState('');
  const [uploadComment, setUploadComment] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const fileInputRef = useRef(null);

  const fetchPosts = useCallback(async () => {
    const { data, error } = await supabase
      .from('posts_with_votes')
      .select('*')
      .order('vote_count', { ascending: false });
    if (error) throw error;
    return data || [];
  }, []);

  useEffect(() => {
    const voterId = getVoterId();
    const init = async () => {
      try {
        const [postsData, votesRes] = await Promise.all([
          fetchPosts(),
          supabase.from('votes').select('post_id').eq('voter_id', voterId),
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
  }, [fetchPosts]);

  const handleVote = async (id) => {
    const voterId = getVoterId();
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
          .eq('post_id', id).eq('voter_id', voterId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('votes')
          .insert({ post_id: id, voter_id: voterId });
        // 23505 = UNIQUE 제약 위반 (중복 투표) - 이미 반영된 것으로 간주
        if (error && error.code !== '23505') throw error;
      }
    } catch (err) {
      // 에러 시 낙관적 업데이트 되돌리기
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

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFile(file);
    if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    setUploadPreview(URL.createObjectURL(file));
  };

  const resetUploadForm = () => {
    setUploadFile(null);
    if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    setUploadPreview(null);
    setUploadName('');
    setUploadDept('');
    setUploadStyle('');
    setUploadComment('');
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUpload = async () => {
    if (!uploadFile || !uploadName.trim() || !uploadDept.trim()) {
      setUploadError('이름, 학과, 사진은 필수입니다.');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const ext = uploadFile.name.split('.').pop().toLowerCase();
      const fileName = `${crypto.randomUUID()}.${ext}`;

      const { error: storageErr } = await supabase.storage
        .from('ootd-images')
        .upload(fileName, uploadFile);
      if (storageErr) throw storageErr;

      const { data: urlData } = supabase.storage
        .from('ootd-images')
        .getPublicUrl(fileName);

      const { error: insertErr } = await supabase.from('posts').insert({
        name: uploadName.trim(),
        dept: uploadDept.trim(),
        style: uploadStyle.trim() || '기타',
        comment: uploadComment.trim(),
        image_url: urlData.publicUrl,
      });
      if (insertErr) throw insertErr;

      const newPosts = await fetchPosts();
      setPosts(newPosts);
      resetUploadForm();
      setShowUploadModal(false);
      setView('gallery');
    } catch (err) {
      setUploadError('업로드에 실패했습니다: ' + err.message);
    } finally {
      setUploading(false);
    }
  };

  const sortedPosts = [...posts].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));
  const topThree = sortedPosts.slice(0, 3);
  const totalVotes = posts.reduce((a, p) => a + (p.vote_count || 0), 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin mx-auto text-lime-500" />
          <p className="font-mono text-sm mt-4 text-stone-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
        <div className="text-center max-w-md mx-auto px-4">
          <div className="font-mono text-7xl text-lime-500 mb-4 font-black">!</div>
          <h2 className="font-bold text-xl mb-2">연결 오류가 발생했어요</h2>
          <p className="font-mono text-sm text-stone-500 mb-6">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="bg-black text-lime-300 px-6 py-3 font-mono text-sm font-bold hover:bg-lime-300 hover:text-black transition-all border border-black"
          >
            새로고침
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500;700;900&family=Bodoni+Moda:ital,wght@0,400;0,700;0,900;1,400&family=Space+Mono:wght@400;700&display=swap');

        .font-display { font-family: 'Bodoni Moda', serif; }
        .font-mono { font-family: 'Space Mono', monospace; }

        @keyframes marquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        .marquee { animation: marquee 30s linear infinite; }

        @keyframes float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
        }
        .float { animation: float 3s ease-in-out infinite; }

        @keyframes pulse-heart {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.3); }
        }
        .heart-pop { animation: pulse-heart 0.4s ease-out; }

        .grain::before {
          content: '';
          position: absolute;
          inset: 0;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.15'/%3E%3C/svg%3E");
          pointer-events: none;
          mix-blend-mode: multiply;
        }

        .scroll-smooth { scroll-behavior: smooth; }
      `}</style>

      {/* 상단 마퀴 */}
      <div className="bg-black text-white py-2 overflow-hidden whitespace-nowrap">
        <div className="marquee inline-block">
          <span className="font-mono text-xs mx-8">★ OZR · 2026 봄 축제 OOTD 콘테스트 ★ 5월 15일~17일 개최 ★ 1등 상금 50만원 ★ 부스 B-12에서 촬영 ★ 투표는 5월 17일 자정까지 ★</span>
          <span className="font-mono text-xs mx-8">★ OZR · 2026 봄 축제 OOTD 콘테스트 ★ 5월 15일~17일 개최 ★ 1등 상금 50만원 ★ 부스 B-12에서 촬영 ★ 투표는 5월 17일 자정까지 ★</span>
        </div>
      </div>

      {/* 네비게이션 */}
      <nav className="sticky top-0 z-40 bg-stone-50/90 backdrop-blur-md border-b border-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between">
          <button onClick={() => setView('home')} className="flex items-center gap-2">
            <div className="w-8 h-8 sm:w-10 sm:h-10 bg-black rounded-full flex items-center justify-center">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-lime-300" />
            </div>
            <span className="font-display font-black text-xl sm:text-2xl italic">OZR</span>
          </button>

          <div className="hidden md:flex items-center gap-8">
            <button onClick={() => setView('home')} className={`font-mono text-sm hover:text-lime-600 transition ${view === 'home' ? 'text-black underline underline-offset-4' : 'text-stone-600'}`}>HOME</button>
            <button onClick={() => setView('gallery')} className={`font-mono text-sm hover:text-lime-600 transition ${view === 'gallery' ? 'text-black underline underline-offset-4' : 'text-stone-600'}`}>GALLERY</button>
            <button onClick={() => setView('ranking')} className={`font-mono text-sm hover:text-lime-600 transition ${view === 'ranking' ? 'text-black underline underline-offset-4' : 'text-stone-600'}`}>RANKING</button>
          </div>

          <button
            onClick={() => setShowUploadModal(true)}
            className="bg-black text-lime-300 px-3 py-2 sm:px-5 sm:py-2.5 font-mono text-xs sm:text-sm font-bold hover:bg-lime-300 hover:text-black transition-all border border-black flex items-center gap-1.5 sm:gap-2"
          >
            <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">UPLOAD</span>
            <span className="sm:hidden">+</span>
          </button>
        </div>

        {/* 모바일 하단 탭 */}
        <div className="md:hidden flex border-t border-stone-200">
          <button onClick={() => setView('home')} className={`flex-1 py-2 font-mono text-xs ${view === 'home' ? 'bg-black text-lime-300' : 'text-stone-600'}`}>HOME</button>
          <button onClick={() => setView('gallery')} className={`flex-1 py-2 font-mono text-xs border-x border-stone-200 ${view === 'gallery' ? 'bg-black text-lime-300' : 'text-stone-600'}`}>GALLERY</button>
          <button onClick={() => setView('ranking')} className={`flex-1 py-2 font-mono text-xs ${view === 'ranking' ? 'bg-black text-lime-300' : 'text-stone-600'}`}>RANKING</button>
        </div>
      </nav>

      {/* HOME 뷰 */}
      {view === 'home' && (
        <>
          {/* 히어로 */}
          <section className="relative overflow-hidden border-b border-black">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20 lg:py-28 relative">
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-12 lg:col-span-8">
                  <div className="font-mono text-xs tracking-widest mb-4 sm:mb-6">ISSUE №26 · SPRING FESTIVAL · EST. 2026</div>
                  <h1 className="font-display font-black text-5xl sm:text-7xl lg:text-9xl leading-[0.85] tracking-tight">
                    Outfit<br/>
                    <span className="italic">of the</span><br/>
                    <span className="bg-lime-300 px-2 sm:px-4 inline-block -rotate-2">Day.</span>
                  </h1>
                  <p className="mt-6 sm:mt-10 text-base sm:text-lg lg:text-xl text-stone-700 max-w-xl leading-relaxed">
                    축제 부스에서 찍은 나만의 OOTD로 참여하고,<br className="hidden sm:inline"/>
                    캠퍼스의 투표로 스타일 아이콘이 되어보세요.
                  </p>
                  <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row gap-3 sm:gap-4">
                    <button
                      onClick={() => setShowUploadModal(true)}
                      className="bg-black text-lime-300 px-6 sm:px-8 py-3 sm:py-4 font-mono text-sm font-bold hover:bg-lime-300 hover:text-black transition-all border border-black flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      내 OOTD 올리기
                    </button>
                    <button
                      onClick={() => setView('gallery')}
                      className="bg-transparent text-black px-6 sm:px-8 py-3 sm:py-4 font-mono text-sm font-bold hover:bg-black hover:text-lime-300 transition-all border border-black"
                    >
                      둘러보고 투표하기 →
                    </button>
                  </div>
                </div>

                {posts.length >= 3 && (
                  <div className="col-span-12 lg:col-span-4 relative hidden lg:block">
                    <div className="relative h-full">
                      <div className="absolute top-0 right-0 w-48 h-64 bg-white border border-black shadow-[8px_8px_0_0_#000] overflow-hidden rotate-6 float">
                        <img src={posts[0].image_url} className="w-full h-full object-cover" alt="" />
                      </div>
                      <div className="absolute top-20 right-24 w-44 h-56 bg-white border border-black shadow-[8px_8px_0_0_#000] overflow-hidden -rotate-6 float" style={{ animationDelay: '0.5s' }}>
                        <img src={posts[2].image_url} className="w-full h-full object-cover" alt="" />
                      </div>
                      <div className="absolute bottom-0 right-8 w-40 h-52 bg-white border border-black shadow-[8px_8px_0_0_#000] overflow-hidden rotate-3 float" style={{ animationDelay: '1s' }}>
                        <img src={posts[1].image_url} className="w-full h-full object-cover" alt="" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="absolute -bottom-1 left-0 right-0 h-8 bg-gradient-to-r from-lime-300 via-pink-300 to-lime-300"></div>
          </section>

          {/* 숫자 섹션 */}
          <section className="bg-black text-white py-12 sm:py-16 border-b border-black">
            <div className="max-w-7xl mx-auto px-4 sm:px-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-8 sm:gap-4">
                {[
                  { num: posts.length, label: '참여 OOTD' },
                  { num: totalVotes, label: '누적 투표수' },
                  { num: '50만', label: '1등 상금(₩)' },
                  { num: '3일', label: 'D-DAY' },
                ].map((item, i) => (
                  <div key={i} className="text-center">
                    <div className="font-display font-black text-4xl sm:text-5xl lg:text-6xl text-lime-300">{item.num}</div>
                    <div className="font-mono text-xs mt-2 text-stone-400">{item.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* TOP 3 섹션 */}
          <section className="py-12 sm:py-20 border-b border-black">
            <div className="max-w-7xl mx-auto px-4 sm:px-6">
              <div className="flex items-end justify-between mb-8 sm:mb-12">
                <div>
                  <div className="font-mono text-xs tracking-widest mb-2">LIVE RANKING</div>
                  <h2 className="font-display font-black text-3xl sm:text-5xl italic">Top 3<span className="text-lime-500">.</span></h2>
                </div>
                <button onClick={() => setView('ranking')} className="font-mono text-xs underline underline-offset-4 hover:text-lime-600">전체 순위 보기 →</button>
              </div>

              {topThree.length === 0 ? (
                <div className="text-center py-20 text-stone-400 font-mono text-sm">
                  아직 참가자가 없어요. 첫 번째로 OOTD를 올려보세요!
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
                  {topThree.map((post, i) => (
                    <div
                      key={post.id}
                      onClick={() => setSelectedPost(post)}
                      className={`relative cursor-pointer group ${i === 0 ? 'md:-mt-8' : ''}`}
                    >
                      <div className="absolute -top-4 -left-4 z-10 w-16 h-16 bg-lime-300 rounded-full border-2 border-black flex items-center justify-center font-display font-black text-3xl italic">
                        {i + 1}
                      </div>
                      <div className="aspect-[3/4] bg-stone-200 overflow-hidden border border-black shadow-[8px_8px_0_0_#000] group-hover:shadow-[12px_12px_0_0_#84cc16] transition-all">
                        <img src={post.image_url} alt={post.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                      </div>
                      <div className="mt-4 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-lg">{post.name}</div>
                          <div className="font-mono text-xs text-stone-600">{post.dept}</div>
                        </div>
                        <div className="flex items-center gap-1 bg-black text-lime-300 px-3 py-1.5 font-mono text-sm font-bold">
                          <Heart className="w-3.5 h-3.5 fill-lime-300" /> {post.vote_count || 0}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 참여 방법 */}
          <section className="py-12 sm:py-20 bg-stone-100 border-b border-black relative grain">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 relative">
              <div className="font-mono text-xs tracking-widest mb-2">HOW TO JOIN</div>
              <h2 className="font-display font-black text-3xl sm:text-5xl italic mb-10 sm:mb-16">참여 방법<span className="text-lime-500">.</span></h2>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
                {[
                  { step: '01', title: '부스 방문', desc: '축제 기간 중 B-12 포토 부스에 들러 오늘의 OOTD를 촬영하세요.' },
                  { step: '02', title: '사진 업로드', desc: '촬영한 사진을 이 사이트에 간단한 정보와 함께 올려주세요.' },
                  { step: '03', title: '투표 & 공유', desc: '친구들에게 공유하고 다른 참가자에게도 투표해주세요!' },
                ].map((item, i) => (
                  <div key={i} className="bg-white border border-black p-6 sm:p-8 shadow-[6px_6px_0_0_#000] hover:shadow-[10px_10px_0_0_#84cc16] transition-all">
                    <div className="font-display font-black text-6xl sm:text-7xl italic text-lime-500">{item.step}</div>
                    <h3 className="font-bold text-xl sm:text-2xl mt-4">{item.title}</h3>
                    <p className="text-sm sm:text-base text-stone-600 mt-3 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      )}

      {/* GALLERY 뷰 */}
      {view === 'gallery' && (
        <section className="py-8 sm:py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex items-end justify-between mb-8 border-b border-black pb-6">
              <div>
                <div className="font-mono text-xs tracking-widest mb-2">ALL POSTS · {posts.length}</div>
                <h2 className="font-display font-black text-4xl sm:text-6xl italic">Gallery<span className="text-lime-500">.</span></h2>
              </div>
              <div className="font-mono text-xs text-stone-600 hidden sm:block">
                ♡ 눌러서 투표하기
              </div>
            </div>

            {posts.length === 0 ? (
              <div className="text-center py-20 text-stone-400 font-mono text-sm">
                아직 참가자가 없어요. 첫 번째로 OOTD를 올려보세요!
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
                {posts.map((post, i) => (
                  <div key={post.id} className="group">
                    <div
                      onClick={() => setSelectedPost(post)}
                      className="aspect-[3/4] bg-stone-200 overflow-hidden border border-black cursor-pointer relative"
                    >
                      <img src={post.image_url} alt={post.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-all"></div>
                      <div className="absolute top-2 left-2 bg-white/90 backdrop-blur px-2 py-1 font-mono text-[10px] border border-black">
                        #{String(i + 1).padStart(3, '0')}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <div className="min-w-0">
                        <div className="font-bold text-sm sm:text-base truncate">{post.name}</div>
                        <div className="font-mono text-[10px] sm:text-xs text-stone-600 truncate">{post.style}</div>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleVote(post.id); }}
                        className={`flex items-center gap-1 px-2 py-1 font-mono text-xs font-bold border border-black transition-all ${votedPosts.has(post.id) ? 'bg-lime-300 text-black' : 'bg-white text-black hover:bg-black hover:text-lime-300'}`}
                      >
                        <Heart className={`w-3 h-3 ${votedPosts.has(post.id) ? 'fill-black heart-pop' : ''}`} />
                        {post.vote_count || 0}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* RANKING 뷰 */}
      {view === 'ranking' && (
        <section className="py-8 sm:py-12">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="mb-8 border-b border-black pb-6">
              <div className="font-mono text-xs tracking-widest mb-2 flex items-center gap-2">
                <TrendingUp className="w-3 h-3" /> LIVE UPDATE
              </div>
              <h2 className="font-display font-black text-4xl sm:text-6xl italic">Ranking<span className="text-lime-500">.</span></h2>
            </div>

            {sortedPosts.length === 0 ? (
              <div className="text-center py-20 text-stone-400 font-mono text-sm">
                아직 참가자가 없어요. 첫 번째로 OOTD를 올려보세요!
              </div>
            ) : (
              <>
                {/* 시상대 - PC/태블릿 */}
                {topThree.length >= 2 && (
                  <div className="hidden sm:grid grid-cols-3 gap-4 mb-12 items-end">
                    {[topThree[1], topThree[0], topThree[2]].map((post, idx) => {
                      if (!post) return <div key={idx} />;
                      const actualRank = idx === 0 ? 2 : idx === 1 ? 1 : 3;
                      const heights = { 1: 'h-80', 2: 'h-64', 3: 'h-56' };
                      const colors = { 1: 'bg-lime-300', 2: 'bg-stone-200', 3: 'bg-orange-200' };
                      return (
                        <div key={post.id} className="relative">
                          <div className="aspect-[3/4] overflow-hidden border border-black shadow-[6px_6px_0_0_#000] mb-3 cursor-pointer" onClick={() => setSelectedPost(post)}>
                            <img src={post.image_url} alt="" className="w-full h-full object-cover" />
                          </div>
                          <div className={`${colors[actualRank]} ${heights[actualRank]} border border-black shadow-[6px_6px_0_0_#000] p-4 flex flex-col justify-between`}>
                            <div>
                              <div className="font-display font-black text-6xl italic">{actualRank}</div>
                              {actualRank === 1 && <Trophy className="w-6 h-6 mt-2" />}
                            </div>
                            <div>
                              <div className="font-bold text-lg">{post.name}</div>
                              <div className="font-mono text-xs mt-1">{post.dept}</div>
                              <div className="font-mono text-sm mt-2 flex items-center gap-1">
                                <Heart className="w-3 h-3 fill-current" /> {post.vote_count || 0}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 전체 리스트 */}
                <div className="space-y-2">
                  <div className="font-mono text-xs tracking-widest mb-4 text-stone-600">FULL LIST</div>
                  {sortedPosts.map((post, i) => (
                    <div
                      key={post.id}
                      onClick={() => setSelectedPost(post)}
                      className={`flex items-center gap-3 sm:gap-6 p-3 sm:p-4 border border-black cursor-pointer hover:bg-lime-50 transition-all ${i < 3 ? 'bg-lime-50' : 'bg-white'}`}
                    >
                      <div className={`font-display font-black text-2xl sm:text-4xl italic w-10 sm:w-16 ${i === 0 ? 'text-lime-600' : i < 3 ? 'text-stone-800' : 'text-stone-400'}`}>
                        {i + 1}
                      </div>
                      <div className="w-12 h-16 sm:w-16 sm:h-20 overflow-hidden border border-black flex-shrink-0">
                        <img src={post.image_url} alt="" className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-sm sm:text-lg truncate">{post.name}</div>
                        <div className="font-mono text-[10px] sm:text-xs text-stone-600 truncate">{post.dept} · {post.style}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono text-xs text-stone-500">VOTES</div>
                        <div className="font-display font-black text-xl sm:text-2xl">{post.vote_count || 0}</div>
                      </div>
                      {i < 3 && <Award className="w-5 h-5 sm:w-6 sm:h-6 text-lime-600 hidden sm:block" />}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* 상세 모달 */}
      {selectedPost && (
        <div
          className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          onClick={() => setSelectedPost(null)}
        >
          <div
            className="bg-white max-w-4xl w-full max-h-[90vh] overflow-auto border border-black shadow-[12px_12px_0_0_#84cc16]"
            onClick={e => e.stopPropagation()}
          >
            <div className="grid grid-cols-1 md:grid-cols-2">
              <div className="aspect-[3/4] md:aspect-auto overflow-hidden border-b md:border-b-0 md:border-r border-black">
                <img src={selectedPost.image_url} alt="" className="w-full h-full object-cover" />
              </div>
              <div className="p-6 sm:p-8 flex flex-col">
                <div className="flex items-start justify-between mb-4">
                  <div className="font-mono text-xs text-stone-400">{new Date(selectedPost.created_at).toLocaleDateString('ko-KR')}</div>
                  <button onClick={() => setSelectedPost(null)} className="hover:text-lime-600">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <h3 className="font-display font-black text-3xl sm:text-4xl italic">{selectedPost.name}</h3>
                <div className="font-mono text-sm text-stone-600 mt-1">{selectedPost.dept}</div>

                <div className="mt-6 pb-6 border-b border-stone-200">
                  <div className="font-mono text-xs text-stone-500 mb-1">STYLE</div>
                  <div className="inline-block bg-lime-300 px-3 py-1 border border-black font-bold">{selectedPost.style}</div>
                </div>

                {selectedPost.comment && (
                  <div className="mt-6">
                    <div className="font-mono text-xs text-stone-500 mb-2">COMMENT</div>
                    <p className="text-stone-800 italic">"{selectedPost.comment}"</p>
                  </div>
                )}

                <div className="mt-auto pt-8">
                  <button
                    onClick={() => handleVote(selectedPost.id)}
                    className={`w-full py-4 font-mono font-bold flex items-center justify-center gap-2 border border-black transition-all ${votedPosts.has(selectedPost.id) ? 'bg-lime-300 text-black' : 'bg-black text-lime-300 hover:bg-lime-300 hover:text-black'}`}
                  >
                    <Heart className={`w-5 h-5 ${votedPosts.has(selectedPost.id) ? 'fill-black' : 'fill-lime-300'}`} />
                    {votedPosts.has(selectedPost.id) ? '투표 완료' : '투표하기'} · {selectedPost.vote_count || 0}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 업로드 모달 */}
      {showUploadModal && (
        <div
          className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          onClick={() => { if (!uploading) { setShowUploadModal(false); resetUploadForm(); } }}
        >
          <div
            className="bg-white max-w-lg w-full border border-black shadow-[12px_12px_0_0_#84cc16] max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-6 sm:p-8">
              <div className="flex items-start justify-between mb-6">
                <div>
                  <div className="font-mono text-xs tracking-widest">NEW SUBMISSION</div>
                  <h3 className="font-display font-black text-3xl italic mt-1">내 OOTD 올리기<span className="text-lime-500">.</span></h3>
                </div>
                <button
                  onClick={() => { if (!uploading) { setShowUploadModal(false); resetUploadForm(); } }}
                  className="hover:text-lime-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                {/* 사진 업로드 영역 */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-[3/4] bg-stone-100 border-2 border-dashed border-black flex flex-col items-center justify-center cursor-pointer hover:bg-lime-50 transition-all overflow-hidden"
                >
                  {uploadPreview ? (
                    <img src={uploadPreview} alt="preview" className="w-full h-full object-cover" />
                  ) : (
                    <>
                      <Camera className="w-12 h-12 text-stone-400" />
                      <div className="font-mono text-sm mt-3 text-stone-600">사진 업로드 / 드래그</div>
                      <div className="font-mono text-xs mt-1 text-stone-400">JPG, PNG · 최대 10MB</div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-mono text-xs text-stone-600">이름 *</label>
                    <input
                      type="text"
                      value={uploadName}
                      onChange={e => setUploadName(e.target.value)}
                      className="w-full mt-1 px-3 py-2.5 border border-black font-mono text-sm focus:outline-none focus:bg-lime-50"
                      placeholder="김OOTD"
                    />
                  </div>
                  <div>
                    <label className="font-mono text-xs text-stone-600">학과 *</label>
                    <input
                      type="text"
                      value={uploadDept}
                      onChange={e => setUploadDept(e.target.value)}
                      className="w-full mt-1 px-3 py-2.5 border border-black font-mono text-sm focus:outline-none focus:bg-lime-50"
                      placeholder="의류학과"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-mono text-xs text-stone-600">스타일 태그</label>
                  <input
                    type="text"
                    value={uploadStyle}
                    onChange={e => setUploadStyle(e.target.value)}
                    className="w-full mt-1 px-3 py-2.5 border border-black font-mono text-sm focus:outline-none focus:bg-lime-50"
                    placeholder="예: Y2K 스트릿, 미니멀 시크"
                  />
                </div>

                <div>
                  <label className="font-mono text-xs text-stone-600">한마디</label>
                  <textarea
                    rows="2"
                    value={uploadComment}
                    onChange={e => setUploadComment(e.target.value)}
                    className="w-full mt-1 px-3 py-2.5 border border-black font-mono text-sm focus:outline-none focus:bg-lime-50 resize-none"
                    placeholder="오늘의 코디 포인트는?"
                  />
                </div>

                {uploadError && (
                  <div className="bg-red-50 border border-red-300 px-3 py-2 font-mono text-xs text-red-700">
                    {uploadError}
                  </div>
                )}

                <button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="w-full bg-black text-lime-300 py-4 font-mono font-bold hover:bg-lime-300 hover:text-black transition-all border border-black flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      업로드 중...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      제출하기
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 푸터 */}
      <footer className="bg-black text-white py-8 sm:py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="font-display font-black text-2xl italic">OZR</div>
              <div className="font-mono text-xs text-stone-400 mt-1">2026 SPRING FESTIVAL · OOTD CONTEST</div>
            </div>
            <div className="font-mono text-xs text-stone-400">
              ⓒ 2026 CAMPUS FESTIVAL COMMITTEE
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
