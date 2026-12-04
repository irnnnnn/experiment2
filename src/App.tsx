import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import { endAt, get, limitToLast, onValue, orderByChild, push, query, ref, serverTimestamp, update } from 'firebase/database';
import { ArrowDown, ArrowLeft, Check, CheckCheck, CircleHelp, LoaderCircle, LogOut, MessageCircleMore, Moon, SendHorizontal, Sun, Users, Wifi, WifiOff } from 'lucide-react';
import { auth, db } from './firebase';

type ChatMessage = { id: string; uid: string; nickname: string; text: string; createdAt: number };
type Member = { nickname: string; lastReadAt?: number; lastSeen?: number };
const PAGE_SIZE = 60;
const formatTime = (date: number) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' }).format(date);
const formatDay = (date: number) => new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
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
  const [knownOldest, setKnownOldest] = useState<string|null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(true);
  const [theme, setTheme] = useState<'dark'|'light'>(() => {
    try { return localStorage.getItem('kolo-theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
  });
  const listRef = useRef<HTMLDivElement|null>(null);
  const bottomRef = useRef<HTMLDivElement|null>(null);
  const wantScrollRef = useRef(true);
  const olderRef = useRef<ChatMessage[]>([]);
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
    if (!user || !nickname || document.visibilityState !== 'visible') return;
    const t = Math.max(time || latestRef.current, Date.now());
    if (t <= lastMarkedRef.current + 1500) return;
    lastMarkedRef.current = t;
    try { await update(ref(db, 'chat/users/' + user.uid), { nickname, lastReadAt: serverTimestamp(), lastSeen: serverTimestamp() }); }
    catch { lastMarkedRef.current = 0; }
  }, [user, nickname]);

  useEffect(() => {
    if (!user || !nickname) return;
    let active = true;
    setChatLoading(true);
    olderRef.current = [];
    setKnownOldest(null);
    setMessages([]);
    const latestQuery = query(ref(db,'chat/messages'), orderByChild('createdAt'), limitToLast(PAGE_SIZE));
    const offMessages = onValue(latestQuery, snap => {
      if (!active) return;
      const recent: ChatMessage[] = [];
      snap.forEach(child => { recent.push(messageFromSnapshot(child)); });
      const node = listRef.current;
      wantScrollRef.current = !node || (node.scrollHeight - node.scrollTop - node.clientHeight < 170);
      const ids = new Set(recent.map(m => m.id));
      const history = olderRef.current.filter(m => !ids.has(m.id));
      const merged = [...history, ...recent].sort((a,b) => a.createdAt-b.createdAt || a.id.localeCompare(b.id));
      latestRef.current = merged.length ? merged[merged.length-1].createdAt : 0;
      setMessages(merged);
      setHasOlder(knownOldest !== (merged[0]?.id || null) && (recent.length === PAGE_SIZE || history.length > 0));
      setChatLoading(false);
      setError('');
      if (merged.length) void markRead(latestRef.current);
    }, e => { setError('Не вдалося завантажити повідомлення: ' + e.message); setChatLoading(false); });
    const offUsers = onValue(ref(db,'chat/users'), s => { if(active) setMembers(s.val() || {}); }, e => setError('Помилка завантаження учасників: ' + e.message));
    void update(ref(db,'chat/users/' + user.uid), { nickname, lastReadAt: serverTimestamp(), lastSeen: serverTimestamp() }).catch(e=>setError(e.message));
    return () => { active = false; offMessages(); offUsers(); };
  }, [user, nickname, markRead, knownOldest]);
  useEffect(() => {
    if (!nickname) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void markRead(); };
    document.addEventListener('visibilitychange', onVisible);
    const onFocus = () => void markRead();
    window.addEventListener('focus', onFocus);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onFocus); };
  }, [nickname, markRead]);
  useLayoutEffect(() => {
    if (wantScrollRef.current) bottomRef.current?.scrollIntoView({ block:'end' });
  }, [messages]);
  const handleScroll = () => {
    const node = listRef.current;
    if (!node) return;
    const isAtBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
    setAtBottom(isAtBottom);
    wantScrollRef.current = isAtBottom;
    if (isAtBottom) void markRead();
  };
  async function enter(e:React.FormEvent) {
    e.preventDefault();
    const clean = nameInput.trim().replace(/\s+/g,' ');
    if (clean.length < 2 || clean.length > 24) { setError('Нікнейм має містити від 2 до 24 символів.'); return; }
    if (!user) { setError('Не вдалося підключитися до Firebase.'); return; }
    try {
      await update(ref(db,'chat/users/'+user.uid), { nickname: clean, lastReadAt: serverTimestamp(), lastSeen: serverTimestamp() });
      localStorage.setItem('kolo-nickname', clean);
      setNickname(clean);
      setError('');
    } catch (err) { setError('Немає доступу до бази: ' + (err as Error).message); }
  }
  async function send(e?:React.FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || !user || !nickname || sending) return;
    if (text.length > 2000) { setError('Максимум 2000 символів у повідомленні.'); return; }
    setSending(true);
    try {
      await push(ref(db,'chat/messages'), { uid:user.uid, nickname, text, createdAt: serverTimestamp() });
      setDraft('');
      setError('');
      wantScrollRef.current = true;
    } catch (err) { setError('Не вдалося відправити: ' + (err as Error).message); }
    finally { setSending(false); }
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
      setHasOlder(older.length >= PAGE_SIZE);
      if (older.length < PAGE_SIZE) setKnownOldest(next[0]?.id || first.id);
      requestAnimationFrame(()=> { if (node) node.scrollTop = node.scrollHeight - oldHeight + node.scrollTop; });
    } catch(e) { setError('Не вдалося завантажити історію: ' + (e as Error).message); }
    finally { setLoadingOlder(false); }
  }
  const userCount = Object.keys(members).length;
  const unread = !atBottom && messages.length > 0;
  const seenBySomeone = (m:ChatMessage) => Object.entries(members).some(([id, member])=> id !== m.uid && (member.lastReadAt || 0) >= m.createdAt);
  if (authLoading) return <main className="center-screen"><LoaderCircle className="spin" size={36}/><p>Підключення до чату...</p></main>;
  if (!nickname) return <main className="join-screen"><section className="join-card">
    <div className="brand-symbol"><MessageCircleMore size={36}/></div><span className="eyebrow">ОДИН ЧАТ. БЕЗ ЗАЙВОГО.</span>
    <h1>Привіт, це <span>Коло.</span></h1><p className="join-description">Тут усі спілкуються разом. Обери нікнейм — і приєднуйся до розмови.</p>
    <form onSubmit={enter}><label htmlFor="nickname">Твій нікнейм</label><input id="nickname" autoFocus maxLength={24} value={nameInput} onChange={e=>setNameInput(e.target.value)} placeholder="Наприклад, Соня" autoComplete="nickname"/><button className="join-button" type="submit" disabled={!user}>Увійти в чат <ArrowLeft size={19} className="arrow-right"/></button></form>
    {error && <p role="alert" className="error">{error}</p>}<p className="join-note">Без реєстрації та пароля. Нікнейм збережеться на цьому пристрої.</p>
  </section></main>;
  return <div className="app-layout">
    <aside className="sidebar"><div className="side-top"><div className="mini-brand"><MessageCircleMore size={23}/></div><div><strong>Коло</strong><small>твоє місце для спілкування</small></div></div>
      <div className="section-label">ПОВІДОМЛЕННЯ</div><div className="room-selected"><div className="room-icon"><Users size={22}/></div><div className="room-copy"><strong>Загальний чат</strong><span>Одна розмова для всіх</span></div><span className="room-dot"/></div>
      <div className="sidebar-bottom"><div className="tip"><CircleHelp size={17}/><span>Усі повідомлення бачать учасники цього чату.</span></div><div className="profile"><span className="profile-icon">{nickname[0]?.toUpperCase()}</span><span className="profile-label"><strong>{nickname}</strong><small>Твій профіль</small></span><button className="icon-button" title="Змінити нікнейм" aria-label="Змінити нікнейм" onClick={()=>{setNameInput(nickname);setNickname('');localStorage.removeItem('kolo-nickname');}}><LogOut size={19}/></button></div></div>
    </aside>
    <section className="chat-panel"><header className="chat-header"><div className="header-identity"><span className="header-room-icon"><Users size={22}/></span><div><h2>Загальний чат</h2><p><span className={'status-dot '+(connected?'':'offline')}/>{connected ? 'На зв’язку' : 'Немає з’єднання'} <span className="header-separator">·</span> {userCount} учасників</p></div></div><div className="header-actions"><button className="icon-button theme-btn" title="Змінити тему" aria-label="Змінити тему" onClick={()=>setTheme(t=>t==='dark'?'light':'dark')}>{theme==='dark'?<Sun size={20}/>:<Moon size={20}/>}</button><span className="connection-symbol" title={connected?'Підключено':'Немає з’єднання'}>{connected?<Wifi size={18}/>:<WifiOff size={18}/>}</span></div></header>
      <div className="conversation" ref={listRef} onScroll={handleScroll}><div className="conversation-inner">
        {hasOlder && <button className="older-button" onClick={loadOlder} disabled={loadingOlder}>{loadingOlder?'Завантаження...':'↑ Завантажити попередні повідомлення'}</button>}
        {chatLoading ? <div className="empty-state"><LoaderCircle className="spin"/><p>Завантажуємо повідомлення...</p></div> : messages.length===0 ? <div className="empty-state"><div className="empty-icon"><MessageCircleMore size={32}/></div><h3>Почни розмову!</h3><p>Тут поки тихо. Напиши перше повідомлення 👋</p></div> : messages.map((m,i) => {
          const own=m.uid===user?.uid;
          const day=formatDay(m.createdAt||Date.now());
          const prev=messages[i-1];
          const showDay=!prev||formatDay(prev.createdAt||Date.now())!==day;
          const grouped=!!prev&&prev.uid===m.uid&&!showDay;
          return <div key={m.id}>{showDay&&<div className="date-divider"><span>{day}</span></div>}<div className={'message-row '+(own?'mine':'theirs')+(grouped?' grouped':'')}><article className="message-bubble">{!own&&!grouped&&<strong className="sender-name">{m.nickname}</strong>}<p className="message-text">{m.text}</p><div className="message-meta"><time dateTime={new Date(m.createdAt||Date.now()).toISOString()}>{formatTime(m.createdAt||Date.now())}</time>{own&&(seenBySomeone(m)?<CheckCheck size={16} className="read" aria-label="Прочитано іншим учасником"/>:<Check size={16} aria-label="Надіслано"/>)}</div></article></div></div>;
        })}
        <div ref={bottomRef}/>
      </div></div>
      {unread&&<button className="down-button" onClick={()=>{wantScrollRef.current=true;bottomRef.current?.scrollIntoView({behavior:'smooth'});void markRead();}} title="До останніх повідомлень" aria-label="До останніх повідомлень"><ArrowDown size={20}/></button>}
      <footer className="composer-section">{error&&<div className="toast-error" role="alert">{error}<button onClick={()=>setError('')}>×</button></div>}<form className="composer" onSubmit={send}><textarea aria-label="Написати повідомлення" placeholder="Написати повідомлення..." rows={1} maxLength={2000} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/><button type="submit" className="send-button" disabled={!draft.trim()||sending||!connected} aria-label="Надіслати">{sending?<LoaderCircle size={21} className="spin"/>:<SendHorizontal size={21}/>}</button></form><div className="composer-hint">Enter — надіслати <span>·</span> Shift + Enter — новий рядок</div></footer>
    </section>
  </div>;
}
