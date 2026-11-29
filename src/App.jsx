import { useEffect } from 'react';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import SetPassword from './pages/SetPassword.jsx';
import Post from './pages/Post.jsx';
import Shelf from './pages/Shelf.jsx';
import Book from './pages/Book.jsx';
import BookWrite from './pages/BookWrite.jsx';
import Write from './pages/Write.jsx';
import { findPost } from './data/posts.js';
import { useRepoPostReady } from './data/repoPosts.js';
import { useMoves, usePath, useSearch } from './router.js';

// 주소(/post/1, /write …)로 페이지를 나눕니다. 주소 다루는 법은 src/router.js

export default function App() {
  const path = usePath();
  const search = useSearch();
  const moves = useMoves();
  const postMatch = path.match(/^\/post(?:\/([^/]+))?\/?$/);
  // /write 새 글(빈 칸), /write?draft=new-… 임시저장한 새 글 이어 쓰기, /write/<id> 기존 글 수정
  const writeMatch = path.match(/^\/write(?:\/([^/]+))?\/?$/);
  const loginMatch = /^\/login\/?$/.test(path);
  // /set-password 초대·비밀번호 재설정 메일의 링크로 들어온 뒤 비밀번호 정하기
  const setPasswordMatch = /^\/set-password\/?$/.test(path);
  // /shelf/<카테고리>/<책 id> 책장 (책등). 랜딩에서 누른 책이 골라진 채로 열림
  const shelfMatch = path.match(/^\/shelf\/([^/]+)(?:\/([^/]+))?\/?$/);
  // /book/<책 id> 책 구절 읽기, /book/<책 id>/write 구절 쓰기
  const bookMatch = path.match(/^\/book\/([^/]+)(\/write)?\/?$/);
  // 글 보기·수정은 그 글의 본문을 받아 온 뒤에 그림 (본문은 열 때만 받음)
  const postId = postMatch ? findPost(postMatch[1]).id : writeMatch?.[1] ? findPost(writeMatch[1]).id : null;
  const ready = useRepoPostReady(postId);
  const page = postMatch ? 'post' : writeMatch ? 'write' : loginMatch || setPasswordMatch ? 'login' : shelfMatch ? 'shelf' : bookMatch ? 'book' : 'home';

  useEffect(() => {
    document.documentElement.dataset.page = page;
    // 탭 제목: 글이면 "글 제목 - Hanlog" (글 주소 페이지(dist/post/…)로 들어와 다른 곳으로 옮겨도 남지 않게 매번 정함)
    const title = postMatch ? findPost(postMatch[1])?.title : null;
    // 책 페이지는 책 제목을 알고 있는 그 페이지가 정함
    if (page !== 'book') document.title = title ? `${title} - Hanlog` : 'Hanlog';
    if (page !== 'home') window.scrollTo(0, 0);
  }, [page, path]); // postMatch 는 path 에서 나옴

  if ((postMatch || writeMatch) && !ready) return null;
  if (postMatch) return <Post id={postMatch[1]} />;
  if (loginMatch) return <Login />;
  if (setPasswordMatch) return <SetPassword />;
  if (shelfMatch) return <Shelf
        name={decodeURIComponent(shelfMatch[1])}
        bookId={shelfMatch[2] && decodeURIComponent(shelfMatch[2])}
      />;
  if (bookMatch) {
    const bookId = decodeURIComponent(bookMatch[1]);
    return bookMatch[2] ? <BookWrite key={bookId} bookId={bookId} /> : <Book key={bookId} bookId={bookId} />;
  }
  if (writeMatch) {
    const draftId = writeMatch[1] ? null : new URLSearchParams(search).get('draft');
    // 옮겨 올 때마다 새로 엶 (글쓰기에서 글쓰기를 다시 눌러도 빈 칸으로)
    return <Write key={moves} editId={writeMatch[1]} draftId={draftId} />;
  }
  return <Landing />;
}
