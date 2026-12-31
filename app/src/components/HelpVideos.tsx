import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { AUDIENCES, audienceText, clock, fileProblem, findVideos, moveUp, type HelpVideo } from '../lib/helpVideos';

/** The videos this login can see, in order. null while loading. */
export function useHelpVideos() {
  const [videos, setVideos] = useState<HelpVideo[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error: e } = await supabase.from('help_videos').select('id, title, about, roles, file_path, link, seconds, sort, active').order('sort').order('created_at');
    if (e) { setError('The videos did not load. They need signal.'); setVideos(v => v ?? []); } else { setError(''); setVideos(data as HelpVideo[]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { videos, error, load };
}

/** Length of a picked file, or null if this browser cannot read it. */
const lengthOf = (f: File) => new Promise<number | null>(done => {
  const el = document.createElement('video'), url = URL.createObjectURL(f);
  const end = (n: number | null) => { clearTimeout(t); URL.revokeObjectURL(url); done(n); };
  const t = setTimeout(() => end(null), 8000);
  el.preload = 'metadata';
  el.onloadedmetadata = () => end(Number.isFinite(el.duration) ? Math.round(el.duration) : null);
  el.onerror = () => end(null);
  el.src = url;
});

/** Help > Videos: tap one to play it. Admins also add, edit, move, hide and remove them here. */
export default function HelpVideos({ admin, q, videos, error, load }: { admin: boolean; q: string } & ReturnType<typeof useHelpVideos>) {
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  const [editing, setEditing] = useState<HelpVideo | 'new' | null>(null);
  const [msg, setMsg] = useState('');
  const shown = findVideos(videos ?? [], q);

  const play = async (v: HelpVideo) => {
    if (playing?.id === v.id) { setPlaying(null); return; }
    setMsg('');
    const { data, error: e } = await supabase!.storage.from('help-videos').createSignedUrl(v.file_path!, 6 * 3600);
    if (e || !data) setMsg('That video did not open. Check your signal and try again.'); else setPlaying({ id: v.id, url: data.signedUrl });
  };
  const up = async (v: HelpVideo) => {
    const res = await Promise.all(moveUp(videos ?? [], v.id).map(x => supabase!.from('help_videos').update({ sort: x.sort }).eq('id', x.id)));
    if (res.some(r => r.error)) setMsg('The order did not save. Try again.');
    void load();
  };

  if (editing) return <VideoForm video={editing === 'new' ? null : editing} nextSort={Math.max(-1, ...(videos ?? []).map(v => v.sort)) + 1}
    onDone={() => { setEditing(null); setPlaying(null); void load(); }} onCancel={() => setEditing(null)} />;
  return (
    <div className="hv">
      {(msg || error) && <p className="small warn" role="alert">{msg || error}</p>}
      {videos === null && <p className="muted small">Loading...</p>}
      {videos && !error && shown.length === 0 && <p className="muted small">{q ? 'No video matches. Try another word.' : 'No videos yet.'}</p>}
      {shown.map(v => {
        const on = playing?.id === v.id;
        const body = <>
          <span className="hv-play" aria-hidden>{on ? '■' : '▶'}</span>
          <span className="hv-text"><strong>{v.title}</strong>{v.about && <span className="muted small">{v.about}</span>}
            {admin && <span className="muted small">{v.active ? '' : 'Hidden. '}For: {audienceText(v.roles)}</span>}</span>
          <span className="hv-len small muted">{v.link ? 'Opens a link' : clock(v.seconds)}</span>
        </>;
        return (
          <div key={v.id} className={`hv-item${v.active ? '' : ' off'}`}>
            {v.link ? <a className="hv-row" href={v.link} target="_blank" rel="noreferrer">{body}</a>
              : <button className="hv-row" aria-expanded={on} onClick={() => play(v)}>{body}</button>}
            {on && <video className="hv-player" src={playing.url} controls autoPlay playsInline onError={() => setMsg('This device could not play that video.')} />}
            {admin && <div className="hv-admin">
              <button className="link" onClick={() => setEditing(v)}>Edit</button>
              {!q && videos![0].id !== v.id && <button className="link" onClick={() => up(v)}>Move up</button>}
            </div>}
          </div>
        );
      })}
      {admin && <button className="primary hv-add" onClick={() => setEditing('new')}>Add a video</button>}
    </div>
  );
}

function VideoForm({ video, nextSort, onDone, onCancel }: { video: HelpVideo | null; nextSort: number; onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(video?.title ?? '');
  const [about, setAbout] = useState(video?.about ?? '');
  const [roles, setRoles] = useState<string[]>(video?.roles ?? []);
  const [all, setAll] = useState((video?.roles ?? []).length === 0);
  const [active, setActive] = useState(video?.active ?? true);
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState(video?.link ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [sure, setSure] = useState(false);
  const url = link.trim();
  const hasVideo = !!file || !!url || !!video?.file_path;

  const pick = (f: File | null) => { const p = f && fileProblem(f); setMsg(p || ''); setFile(p ? null : f); };
  const toggle = (rs: string[]) => setRoles(r => (rs.some(x => r.includes(x)) ? r.filter(x => !rs.includes(x)) : [...r, ...rs]));
  const save = async () => {
    if (!file && url && !/^https:\/\/\S+$/i.test(url)) { setMsg('The link must start with https://'); return; }
    setBusy(true); setMsg('');
    const files = supabase!.storage.from('help-videos');
    const row = { title: title.trim(), about: about.trim(), roles: all ? [] : roles, active };
    let source: { file_path: string | null; link: string | null; seconds: number | null } | null = null;
    if (file) {
      const mov = /\.mov$/i.test(file.name) || file.type === 'video/quicktime';
      const path = `${crypto.randomUUID()}.${mov ? 'mov' : 'mp4'}`;
      const seconds = await lengthOf(file);
      const sent = await files.upload(path, file, { contentType: mov ? 'video/quicktime' : 'video/mp4' });
      if (sent.error) { setMsg(`The video did not upload: ${sent.error.message}`); setBusy(false); return; }
      source = { file_path: path, link: null, seconds };
    } else if (url && url !== video?.link) source = { file_path: null, link: url, seconds: null };
    const { error } = video ? await supabase!.from('help_videos').update({ ...row, ...source }).eq('id', video.id)
      : await supabase!.from('help_videos').insert({ ...row, ...source, sort: nextSort });
    if (error) {
      if (source?.file_path) await files.remove([source.file_path]);
      setMsg(`It did not save: ${error.message}`); setBusy(false); return;
    }
    if (source && video?.file_path) await files.remove([video.file_path]);
    onDone();
  };
  const remove = async () => {
    setBusy(true);
    const { error } = await supabase!.from('help_videos').delete().eq('id', video!.id);
    if (error) { setMsg(`It was not removed: ${error.message}`); setBusy(false); return; }
    if (video!.file_path) await supabase!.storage.from('help-videos').remove([video!.file_path]);
    onDone();
  };
  return (
    <div className="hv-form">
      <h3>{video ? 'Edit video' : 'Add a video'}</h3>
      <label>Title<input value={title} placeholder="How to build a proposal" onChange={e => setTitle(e.target.value)} /></label>
      <label>What it shows<input value={about} placeholder="One short sentence" onChange={e => setAbout(e.target.value)} /></label>
      <label>{video?.file_path ? 'Replace the video file (optional)' : 'Video file (MP4 or MOV, up to 50 MB)'}
        <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" onChange={e => pick(e.target.files?.[0] ?? null)} /></label>
      {!file && <label>{video?.file_path ? 'Or replace it with a link' : 'Or paste a link'}<input type="url" value={link} placeholder="https://" onChange={e => setLink(e.target.value)} /></label>}
      <fieldset>
        <legend>Who sees it</legend>
        <label className="check"><input type="checkbox" checked={all} onChange={() => setAll(!all)} /> Everyone</label>
        {!all && AUDIENCES.map(a => <label key={a.label} className="check"><input type="checkbox" checked={a.roles.some(r => roles.includes(r))} onChange={() => toggle(a.roles)} /> {a.label}</label>)}
      </fieldset>
      <label className="check"><input type="checkbox" checked={active} onChange={() => setActive(!active)} /> Show it in Help</label>
      {msg && <p className="small warn" role="alert">{msg}</p>}
      <div className="hv-actions">
        {video && (sure ? <button className="danger" disabled={busy} onClick={remove}>Yes, remove it for good</button> : <button className="link" disabled={busy} onClick={() => setSure(true)}>Remove</button>)}
        <span className="hv-gap" />
        <button disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={busy || !title.trim() || !hasVideo || (!all && roles.length === 0)} onClick={save}>{busy ? (file ? 'Uploading...' : 'Saving...') : 'Save'}</button>
      </div>
    </div>
  );
}
