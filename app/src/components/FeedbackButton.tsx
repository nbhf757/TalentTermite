// Feedback button on every screen (Nathan 2026-12-06). The rep types or dictates what they want changed; the app adds a
// screenshot of the screen, which screen it is and the proposal. "My notes" shows each note's status and what changed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { toJpeg } from 'html-to-image';
import { flushQueue, myFeedback, newDraft, queueDraft, readQueue, sendFeedback, statusText, unseenCount, type FeedbackRow } from '../lib/feedback';

type Props = { screen: string; proposalRef: string | null; showAuthor?: boolean };
const SEEN_KEY = 'talent_feedback_seen';

type SpeechRec = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null };
const SpeechCtor = (): (new () => SpeechRec) | null => {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** Picture of the page behind the feedback panel, shrunk to at most 1100 px wide. */
async function capture(): Promise<string | null> {
  try {
    const el = document.body;
    const ratio = Math.min(1, 1100 / Math.max(1, el.scrollWidth));
    return await toJpeg(el, {
      quality: 0.7, pixelRatio: ratio, backgroundColor: '#ffffff', cacheBust: false,
      filter: n => !(n instanceof HTMLElement && n.dataset?.feedbackUi === '1'),
    });
  } catch { return null; }
}

export default function FeedbackButton({ screen, proposalRef, showAuthor }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'new' | 'mine'>('new');
  const [text, setText] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  const [withShot, setWithShot] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [waiting, setWaiting] = useState(() => readQueue().length);
  const [badge, setBadge] = useState(0);
  const [listening, setListening] = useState(false);
  const rec = useRef<SpeechRec | null>(null);
  const base = useRef('');

  const refresh = useCallback(async () => {
    const r = await myFeedback();
    setRows(r);
    setBadge(unseenCount(r, localStorage.getItem(SEEN_KEY)));
    if (!localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, new Date().toISOString());
  }, []);

  // Send waiting notes when signal comes back; check for news on load.
  useEffect(() => {
    const go = () => flushQueue().then(n => { if (n) { setWaiting(readQueue().length); refresh(); } });
    go(); refresh();
    window.addEventListener('online', go);
    return () => window.removeEventListener('online', go);
  }, [refresh]);

  const start = async () => {
    setNote(null); setTab('new'); setShot(null);
    const s = await capture(); // before the panel opens, so the picture is of the rep's screen
    setShot(s); setWithShot(!!s); setOpen(true);
  };
  const close = () => { rec.current?.stop(); setOpen(false); };
  const showMine = () => {
    setTab('mine'); refresh();
    localStorage.setItem(SEEN_KEY, new Date().toISOString()); setBadge(0);
  };

  const dictate = () => {
    if (listening) { rec.current?.stop(); return; }
    const C = SpeechCtor(); if (!C) return;
    const r = new C(); r.lang = 'en-US'; r.continuous = true; r.interimResults = true;
    base.current = text ? text.replace(/\s*$/, ' ') : '';
    r.onresult = e => {
      let said = '';
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      setText(base.current + said);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r; r.start(); setListening(true);
  };

  const send = async () => {
    if (!text.trim() || busy) return;
    rec.current?.stop();
    const d = newDraft(text, screen, proposalRef, withShot ? shot : null);
    setBusy(true);
    try {
      await sendFeedback(d);
      setNote({ kind: 'ok', text: 'Thanks! Your note went to the office. Check "My notes" to see when it changes.' });
      setText(''); setShot(null); refresh();
    } catch (e) {
      const offline = !navigator.onLine || /fetch|network|Failed to send/i.test((e as Error).message);
      if (offline) {
        setWaiting(queueDraft(d).length);
        setNote({ kind: 'ok', text: 'No signal right now. Your note is saved on this device and will send by itself when you are back online.' });
        setText(''); setShot(null);
      } else setNote({ kind: 'warn', text: (e as Error).message });
    } finally { setBusy(false); }
  };

  const canDictate = !!SpeechCtor();
  return (
    <>
      <button data-feedback-ui="1" className="fb-fab" onClick={start} aria-label="Send feedback">
        Feedback{badge > 0 && <span className="fb-badge">{badge}</span>}
      </button>
      {open && (
        <div data-feedback-ui="1" className="fb-overlay" onClick={e => { if (e.target === e.currentTarget) close(); }}>
          <div className="fb-panel" role="dialog" aria-label="Feedback">
            <div className="fb-tabs">
              <button className={tab === 'new' ? 'fb-tab active' : 'fb-tab'} onClick={() => setTab('new')}>New note</button>
              <button className={tab === 'mine' ? 'fb-tab active' : 'fb-tab'} onClick={showMine}>
                {showAuthor ? 'All notes' : 'My notes'}{badge > 0 && <span className="fb-badge">{badge}</span>}
              </button>
              <button className="fb-close" onClick={close} aria-label="Close">×</button>
            </div>

            {tab === 'new' ? <>
              <p className="small muted" style={{ margin: '4px 0 8px' }}>
                What should work differently? Bugs and small fixes usually show up in the app on their own; bigger changes go to Nathan.
              </p>
              <textarea className="fb-text" rows={5} value={text} onChange={e => setText(e.target.value)} autoFocus
                placeholder={canDictate ? 'Type here, or press the mic and talk' : 'Type here (or use the mic on your keyboard to talk)'} />
              {canDictate && (
                <button className={listening ? 'fb-mic on' : 'fb-mic'} onClick={dictate}>{listening ? 'Stop listening' : '🎤 Talk'}</button>
              )}
              <div className="small muted" style={{ marginTop: 8 }}>On: <b>{screen}</b>{proposalRef ? <> · Proposal <b>{proposalRef}</b></> : null}</div>
              {shot && (
                <div className="fb-shot">
                  <label className="fb-check"><input type="checkbox" checked={withShot} onChange={e => setWithShot(e.target.checked)} /> Include a picture of this screen</label>
                  {withShot && <img src={shot} alt="Screenshot that will be sent" />}
                </div>
              )}
              {note && <p className={note.kind === 'warn' ? 'warn small' : 'small fb-ok'}>{note.text}</p>}
              {waiting > 0 && <p className="small warn-text">{waiting} note{waiting > 1 ? 's' : ''} waiting for signal.</p>}
              <button className="primary" style={{ width: '100%', marginTop: 8 }} disabled={!text.trim() || busy} onClick={send}>
                {busy ? 'Sending…' : 'Send'}
              </button>
            </> : (
              <div className="fb-list">
                {rows === null ? <p className="small muted">Loading…</p>
                : rows.length === 0 ? <p className="small muted">No notes yet.</p>
                : rows.map(r => {
                  const s = statusText(r.status);
                  return (
                    <div key={r.id} className="fb-item">
                      <div className="fb-item-top">
                        <span className={`fb-status ${s.tone}`}>{s.label}</span>
                        <span className="small muted">{new Date(r.created_at).toLocaleDateString()} · {r.screen}{showAuthor && r.user_name ? ` · ${r.user_name}` : ''}</span>
                      </div>
                      <div className="fb-msg">{r.message}</div>
                      {r.response && <div className="fb-resp small">{r.response}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
