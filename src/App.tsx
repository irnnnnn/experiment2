import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import { endAt, get, limitToLast, onValue, orderByChild, push, query, ref, serverTimestamp, update } from 'firebase/database';
import { ArrowDown, ArrowLeft, Check, CheckCheck, LoaderCircle, MessageCircleMore, Moon, SendHorizontal, Sun, Users, Pencil } from 'lucide-react';
import { auth, db } from './firebase';

type ChatMessage = { id: string; uid: string; nickname: string; text: string; createdAt: number };
type Member = { nickname: string; lastReadAt?: number; lastSeen?: number };
const PAGE_SIZE = 60;
const formatTime = (date: number) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' }).format(date);
const dayFormatter = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
const formatDay = (date: number) => {
  const d = new Date(date).toDateString();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
  return d === new Date().toDateString() ? 'Сьогодні' : d === yesterday.toDateString() ? 'Вчора' : dayFormatter.format(date);
};
function messageFromSnapshot(s: {key: string|null;val:()=>unknown}): ChatMessage {
  const v = s.val() as Omit<ChatMessage, 'id'>;
  return { ...v, id: s.key || '' };
}
const storedNickname = () => { try { return localStorage.getItem('kolo-nickname') || ''; } catch { return ''; } };
export default function App() {
  const [user, setUser] = useState<User|null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [nickname, setNickname] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<Record<string,Member>>({});
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [chatLoading, setChatLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [theme, setTheme] = useState<'dark'|'light'>(() => {
    try { return localStorage.getItem('kolo-theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
  });
  const listRef = useRef<HTMLDivElement|null>(null);
  const bottomRef = useRef<HTMLDivElement|null>(null);
  const wantScrollRef = useRef(true);
  const olderRef = useRef<ChatMessage[]>([]);
  const recentRef = useRef<ChatMessage[]>([]);
  const exhaustedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRestore = useRef<number|null>(null);
  const sendingRef = useRef(false);
  const [newCount, setNewCount] = useState(0);
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 144) + 'px'; }
  }, [draft, nickname]);
  const [atBottom, setAtBottom] = useState(true);
  const latestRef = useRef(0);
  const lastMarkedRef = useRef(0);

  useEffect(() => {
    const stop = onAuthStateChanged(auth, u => {
      if (u) { setUser(u); setAuthLoading(false); }
      else signInAnonymously(auth).catch(e => { setError('Не вдалося увійти у Firebase. Увімкніть Anonymous Authentication. ' + e.message); setAuthLoading(false); });
    }, e => { setError(e.message); setAuthLoading(false); });
    return stop;
  }, []);
  useEffect(() => { if (user) { const n = storedNickname(); setNickname(n); setNameInput(n); } }, [user]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('kolo-theme', theme); } catch {}
  }, [theme]);
  useEffect(() => {
    const off = onValue(ref(db,'.info/connected'), s => setConnected(s.val() === true));
    return off;
  }, []);
  const markRead = useCallback(async (time?:number) => {
    if (!user || !nickname || !wantScrollRef.current || document.visibilityState !== 'visible' || !latestRef.current) return;
    const t = time || latestRef.current;
    if (t <= lastMarkedRef.current) return;
    lastMarkedRef.current = t;
    try { await update(ref(db, 'chat/users/' + user.uid), { nickname, lastReadAt: t, lastSeen: serverTimestamp() }); }
    catch { lastMarkedRef.current = 0; }
  }, [user, nickname]);

  useEffect(() => {
    if (!user || !nickname) return;
    let active = true;
    setChatLoading(true);
    olderRef.current = [];
    recentRef.current = [];
    exhaustedRef.current = false;
    lastMarkedRef.current = 0;
    wantScrollRef.current = true;
    setNewCount(0);
    setMessages([]);
    const latestQuery = query(ref(db,'chat/messages'), orderByChild('createdAt'), limitToLast(PAGE_SIZE));
    const offMessages = onValue(latestQuery, snap => {
      if (!active) return;
      const recent: ChatMessage[] = [];
      snap.forEach(child => { recent.push(messageFromSnapshot(child)); });
      const node = listRef.current;
      wantScrollRef.current = !node || (node.scrollHeight - node.scrollTop - node.clientHeight < 170);
      const ids = new Set(recent.map(m => m.id));
      const previous = recentRef.current;
      const retained = previous.filter(m => !ids.has(m.id));
      olderRef.current = [...new Map([...olderRef.current, ...retained].map(m=>[m.id,m])).values()];
      const history = olderRef.current.filter(m => !ids.has(m.id));
      if (previous.length && !wantScrollRef.current) {
        const prevIds = new Set(previous.map(m=>m.id));
        setNewCount(n=>n+recent.filter(m=>!prevIds.has(m.id) && m.uid!==user.uid).length);
      }
      recentRef.current = recent;
      const merged = [...history, ...recent].sort((a,b) => a.createdAt-b.createdAt || a.id.localeCompare(b.id));
      latestRef.current = merged.length ? merged[merged.length-1].createdAt : 0;
      setMessages(merged);
      setHasOlder(!exhaustedRef.current && (recent.length === PAGE_SIZE || history.length > 0));
      setChatLoading(false);
      setError('');
      if (merged.length) void markRead(latestRef.current);
    }, e => { setError('Не вдалося завантажити повідомлення: ' + e.message); setChatLoading(false); });
    const offUsers = onValue(ref(db,'chat/users'), s => { if(active) setMembers(s.val() || {}); }, e => setError('Помилка завантаження учасників: ' + e.message));
    void update(ref(db,'chat/users/' + user.uid), { nickname, lastReadAt: 0, lastSeen: serverTimestamp() }).catch(e=>setError(e.message));
    return () => { active = false; offMessages(); offUsers(); };
  }, [user, nickname, markRead]);
  useEffect(() => {
    if (!nickname) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void markRead(); };
    document.addEventListener('visibilitychange', onVisible);
    const onFocus = () => void markRead();
    window.addEventListener('focus', onFocus);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onFocus); };
  }, [nickname, markRead]);
  useLayoutEffect(() => {
    const node = listRef.current;
    if (node && scrollRestore.current !== null) { node.scrollTop += node.scrollHeight - scrollRestore.current; scrollRestore.current = null; }
    else if (wantScrollRef.current && node) { node.scrollTop = node.scrollHeight; setAtBottom(true); setNewCount(0); }
  }, [messages]);
  const handleScroll = () => {
    const node = listRef.current;
    if (!node) return;
    const isAtBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
    setAtBottom(isAtBottom);
    wantScrollRef.current = isAtBottom;
    if (isAtBottom) { setNewCount(0); void markRead(); }
  };
  async function enter(e:React.FormEvent) {
    e.preventDefault();
    const clean = nameInput.trim().replace(/\s+/g,' ');
    if (clean.length < 2 || clean.length > 24) { setError('Нікнейм має містити від 2 до 24 символів.'); return; }
    if (!user) { setError('Не вдалося підключитися до Firebase.'); return; }
    try {
      await update(ref(db,'chat/users/'+user.uid), { nickname: clean, lastReadAt: 0, lastSeen: serverTimestamp() });
      localStorage.setItem('kolo-nickname', clean);
      setNickname(clean);
      setError('');
    } catch (err) { setError('Немає доступу до бази: ' + (err as Error).message); }
  }
  async function send(e?:React.FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || !user || !nickname || sendingRef.current || !connected) return;
    if (text.length > 2000) { setError('Максимум 2000 символів у повідомленні.'); return; }
    sendingRef.current = true;
    setSending(true);
    try {
      await push(ref(db,'chat/messages'), { uid:user.uid, nickname, text, createdAt: serverTimestamp() });
      setDraft(current=>current.trim()===text?'':current);
      setError('');
      wantScrollRef.current = true;
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
      textareaRef.current?.focus();
    } catch (err) { setError('Не вдалося відправити: ' + (err as Error).message); }
    finally { sendingRef.current = false; setSending(false); }
  }
  async function loadOlder() {
    if (loadingOlder || !messages.length) return;
    setLoadingOlder(true);
    const node = listRef.current;
    const oldHeight = node?.scrollHeight || 0;
    const first = messages[0];
    try {
      const q = query(ref(db,'chat/messages'), orderByChild('createdAt'), endAt(first.createdAt, first.id), limitToLast(PAGE_SIZE+1));
      const snap = await get(q);
      const older: ChatMessage[] = [];
      snap.forEach(child=> { const msg = messageFromSnapshot(child); if(msg.id !== first.id) older.push(msg); });
      const existing = new Set(messages.map(m=>m.id));
      const next = older.filter(m=>!existing.has(m.id));
      olderRef.current = [...next,...olderRef.current].sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));
      wantScrollRef.current = false;
      setMessages(prev=>[...next,...prev].sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id)));
      exhaustedRef.current = older.length < PAGE_SIZE;
      setHasOlder(!exhaustedRef.current);
      scrollRestore.current = oldHeight;
    } catch(e) { setError('Не вдалося завантажити історію: ' + (e as Error).message); }
    finally { setLoadingOlder(false); }
  }
  const userCount = Object.keys(members).length;
  const unread = !atBottom && messages.length > 0;
  const seenBySomeone = (m:ChatMessage) => Object.entries(members).some(([id, member])=> id !== m.uid && (member.lastReadAt || 0) >= m.createdAt);
  if (authLoading) return <main className="center-screen"><LoaderCircle className="spin" size={36}/><p>Підключення до чату...</p></main>;
  if (!nickname) return <main className="join-screen"><section className="join-card">
    <div className="brand-symbol"><MessageCircleMore size={36}/></div><span className="eyebrow">МІСЦЕ ДЛЯ СВОЇХ</span>
    <h1><span>Почуємось.</span></h1><p className="join-description">Одна розмова, багато голосів. Обери нікнейм і долучайся до спілкування.</p>
    <form onSubmit={enter}><label htmlFor="nickname">Твій нікнейм</label><input id="nickname" autoFocus maxLength={24} value={nameInput} onChange={e=>setNameInput(e.target.value)} placeholder="Наприклад, Соня" autoComplete="nickname"/><button className="join-button" type="submit" disabled={!user}>Приєднатися <ArrowLeft size={19} className="arrow-right"/></button></form>
    {error && <p role="alert" className="error">{error}</p>}<p className="join-note">Без реєстрації та пароля. Нікнейм збережеться на цьому пристрої.</p>
  </section></main>;
  return <div className="app-layout">
    <section className="chat-panel"><header className="chat-header"><div className="header-identity"><span className="header-room-icon"><MessageCircleMore size={25}/></span><div><h2>Почуємось<span className="brand-period">.</span></h2><p><span className={'status-dot '+(connected?'':'offline')}/>{connected ? 'Загальна розмова' : 'Відновлюємо з’єднання'} <span className="header-separator">·</span> <Users size={12}/> {userCount}</p></div></div><div className="header-actions"><button className="nickname-button" title="Змінити нікнейм" onClick={()=>{setNameInput(nickname);setNickname('');try{localStorage.removeItem('kolo-nickname')}catch{}}}><span>{nickname}</span><Pencil size={15}/></button><button className="icon-button theme-btn" title="Змінити тему" aria-label="Змінити тему" onClick={()=>setTheme(t=>t==='dark'?'light':'dark')}>{theme==='dark'?<Sun size={20}/>:<Moon size={20}/>}</button></div></header>
      <div className="conversation" ref={listRef} onScroll={handleScroll}><div className="conversation-inner">
        {hasOlder && <button className="older-button" onClick={loadOlder} disabled={loadingOlder}>{loadingOlder?'Завантаження...':'↑ Завантажити попередні повідомлення'}</button>}
        {chatLoading ? <div className="empty-state"><LoaderCircle className="spin"/><p>Завантажуємо повідомлення...</p></div> : messages.length===0 ? <div className="empty-state"><div className="empty-icon"><MessageCircleMore size={32}/></div><h3>Почни розмову!</h3><p>Тут поки тихо. Напиши перше повідомлення 👋</p></div> : messages.map((m,i) => {
          const own=m.uid===user?.uid;
          const day=formatDay(m.createdAt||Date.now());
          const prev=messages[i-1];
          const showDay=!prev||formatDay(prev.createdAt||Date.now())!==day;
          const grouped=!!prev&&prev.uid===m.uid&&prev.nickname===m.nickname&&!showDay&&m.createdAt-prev.createdAt<300000;
          return <div key={m.id}>{showDay&&<div className="date-divider"><span>{day}</span></div>}<div className={'message-row '+(own?'mine':'theirs')+(grouped?' grouped':'')}><article className="message-bubble">{!own&&!grouped&&<strong className="sender-name">{m.nickname}</strong>}<p className="message-text">{m.text}</p><div className="message-meta"><time dateTime={new Date(m.createdAt||Date.now()).toISOString()}>{formatTime(m.createdAt||Date.now())}</time>{own&&(seenBySomeone(m)?<CheckCheck size={16} className="read" aria-label="Прочитано іншим учасником"/>:<Check size={16} aria-label="Надіслано"/>)}</div></article></div></div>;
        })}
        <div ref={bottomRef}/>
      </div></div>
      {unread&&<button className="down-button" onClick={()=>{wantScrollRef.current=true;bottomRef.current?.scrollIntoView({behavior:'smooth'});void markRead();}} title="До останніх повідомлень" aria-label="До останніх повідомлень"><ArrowDown size={20}/>{newCount>0&&<span className="new-count">{newCount>99?'99+':newCount}</span>}</button>}
      <footer className="composer-section">{error&&<div className="toast-error" role="alert">{error}<button onClick={()=>setError('')}>×</button></div>}<form className="composer" onSubmit={send}><textarea ref={textareaRef} aria-label="Написати повідомлення" placeholder={connected?"Напиши щось…":"Очікуємо на з’єднання…"} rows={1} maxLength={2000} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/><button type="submit" className="send-button" disabled={!draft.trim()||sending||!connected} aria-label="Надіслати">{sending?<LoaderCircle size={21} className="spin"/>:<SendHorizontal size={21}/>}</button></form><div className="composer-hint"><span className="keyboard-hint">Enter — надіслати · Shift + Enter — новий рядок</span><span className="draft-count">{draft.length>1800?draft.length+" / 2000":""}</span></div></footer>
    </section>
  </div>;
}
