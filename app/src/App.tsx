import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DrawingScreen, { newSection, sectionIsExtra } from './screens/DrawingScreen';
import { drawingProblems, proposalPlan } from './lib/crewMarks';
import InspectionScreen from './screens/InspectionScreen';
import WorkScreen, { emptyWork, type Work } from './screens/WorkScreen';
import CustomerScreen, { emptyCustomer, type Brand, type Customer } from './screens/CustomerScreen';
import ProposalScreen, { emptySignoff, type Signoff } from './screens/ProposalScreen';
import { totals, type Section } from './lib/footprint';
import type { Answers } from './lib/inspection';
import { emptyBook, loadPriceBook, type PriceBook } from './lib/priceBook';
import { suggest } from './lib/suggestions';
import { clearDraft, loadDraft, saveDraft } from './lib/draft';
import { supabase } from './lib/supabase';
import SignIn, { ALLOWED_DOMAIN, isAllowedEmail, useSession } from './components/SignIn';
import { buildSubmission, submitProposal } from './lib/submit';
import PriceEditor from './screens/PriceEditor';
import OpenProposals from './screens/OpenProposals';
import MaterialsEditor from './screens/MaterialsEditor';
import EducationEditor from './screens/EducationEditor';
import JobsScreen from './screens/JobsScreen';
import CloseoutScreen from './screens/CloseoutScreen';
import type { OpenRow } from './lib/openProposals';
import { emptyWdi, wdiSteps, type Wdi } from './lib/wdi';
import { buildWdiSubmission, reviseDraft, submitWdi, type SavedWdi } from './lib/wdiSubmit';
import WdiList from './screens/WdiList';
import { MoistureScreen, NpmaScreen, WdiSetup } from './screens/WdiForms';
import WdiReportScreen from './screens/WdiReportScreen';
import FeedbackButton from './components/FeedbackButton';
import './App.css';

const STEPS = ['Customer', 'Drawing', 'Inspection', 'Work', 'Proposal'] as const;
type Step = (typeof STEPS)[number] | 'NPMA-33' | 'Moisture' | 'Report';

type Draft = {
  step: Step; sections: Section[]; answers: Answers; comments: string; work: Work;
  brand: Brand; customer: Customer; signoff: Signoff; wdi: Wdi;
};
const freshDraft = (): Draft => ({
  step: 'Customer', sections: [newSection(1)], answers: {}, comments: '', work: emptyWork(),
  brand: 'talent_foundation', customer: emptyCustomer(), signoff: emptySignoff(), wdi: emptyWdi(),
});

export default function App() {
  const [init] = useState<Draft>(() => ({ ...freshDraft(), ...(loadDraft<Draft>() ?? {}) }));
  const [step, setStep] = useState<Step>(init.step);
  const [sections, setSections] = useState<Section[]>(init.sections);
  const [answers, setAnswers] = useState<Answers>(init.answers);
  const [comments, setComments] = useState(init.comments);
  const [work, setWork] = useState<Work>(init.work);
  const [brand, setBrand] = useState<Brand>(init.brand);
  const [customer, setCustomer] = useState<Customer>(init.customer);
  const [signoff, setSignoff] = useState<Signoff>(init.signoff);
  const [wdi, setWdi] = useState<Wdi>({ ...emptyWdi(), ...init.wdi });
  const [fullName, setFullName] = useState('');
  const session = useSession();
  const [isAdmin, setIsAdmin] = useState(false);
  const [canSeeJobs, setCanSeeJobs] = useState(false);
  const [showJobs, setShowJobs] = useState(false);
  const [role, setRole] = useState('');
  const [showCloseout, setShowCloseout] = useState(false);
  const [showWdis, setShowWdis] = useState(false);
  const [editingPrices, setEditingPrices] = useState(false);
  const [showOpen, setShowOpen] = useState(false);
  const [editingMaterials, setEditingMaterials] = useState(false);
  const [editingEducation, setEditingEducation] = useState(false);
  useEffect(() => {
    if (!session || !supabase) { setIsAdmin(false); setCanSeeJobs(false); setRole(''); return; }
    supabase.from('profiles').select('role, full_name').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => { setRole(data?.role ?? ''); setFullName(data?.full_name ?? ''); setIsAdmin(data?.role === 'admin'); setCanSeeJobs(['admin', 'manager', 'office'].includes(data?.role ?? '')); });
  }, [session]);

  useEffect(() => {
    saveDraft<Draft>({ step, sections, answers, comments, work, brand, customer, signoff, wdi });
  }, [step, sections, answers, comments, work, brand, customer, signoff, wdi]);

  // WDI: always Talent Pest Control; the inspector's license fills in from the settings by name.
  useEffect(() => { if (wdi.on && brand !== 'talent_pest') setBrand('talent_pest'); }, [wdi.on, brand]);
  useEffect(() => {
    if (!wdi.on || wdi.license || !fullName || !supabase) return;
    supabase.from('app_settings').select('value').eq('key', 'wdi_licenses').maybeSingle().then(({ data }) => {
      const lic = (data?.value as { licenses?: Record<string, string> } | undefined)?.licenses ?? {};
      const hit = Object.entries(lic).find(([n]) => n.toLowerCase() === fullName.toLowerCase());
      if (hit) setWdi(w => (w.license ? w : { ...w, license: hit[1] }));
    });
  }, [wdi.on, wdi.license, fullName]);
  const steps: readonly Step[] = wdi.on ? wdiSteps(wdi.kind) : STEPS;
  // Safeguard (Nathan 2026-12-04): a drawn crawl space needs its door marked before the rep goes past the drawing.
  const drawIssues = useMemo(() => drawingProblems(sections), [sections]);
  const goStep = (s: Step) => {
    const d = steps.indexOf('Drawing' as Step);
    if (d >= 0 && steps.indexOf(s) > d && drawIssues.length) { setStep('Drawing'); window.alert(drawIssues.join('\n')); return; }
    setStep(s);
  };
  const shownStep: Step = steps.includes(step) ? step : 'Customer';

  const unsent = (signoff.signedAt && signoff.save?.status !== 'saved') || (!signoff.signedAt && signoff.unsigned?.status !== 'saved' && work.lines.length > 0);
  const load = (d: Draft) => {
    setStep(d.step); setSections(d.sections); setAnswers(d.answers); setComments(d.comments);
    setWork(d.work); setBrand(d.brand); setCustomer(d.customer); setSignoff(d.signoff); setWdi({ ...emptyWdi(), ...d.wdi });
  };
  const wdiUnsent = wdi.on && !!wdi.kind && wdi.send?.status !== 'sent';
  const startNew = () => {
    if (!window.confirm(wdiUnsent
      ? 'This WDI inspection has NOT been sent. Clearing it loses it. Start over anyway?'
      : unsent
      ? 'This proposal has NOT been saved to the office. Clearing it loses it. Start a new proposal anyway? (Use "Save, not signed yet" on the Proposal step to keep it.)'
      : 'Start a new proposal? The current one will be cleared from this device.')) return;
    clearDraft(); load(freshDraft()); setShowJobs(false); setShowCloseout(false); setShowWdis(false);
  };
  // Reopen a saved, unsigned proposal so the customer can sign it. Saving or signing updates the same proposal.
  const reopen = (r: OpenRow) => {
    if (unsent && !window.confirm('The proposal on this device has NOT been saved to the office. Opening another one replaces it. Continue?')) return;
    const d = r.app_draft as Partial<Draft>;
    load({
      ...freshDraft(), ...d, step: 'Proposal', wdi: emptyWdi(),
      signoff: { ...emptySignoff(), clientRef: r.client_ref ?? undefined, unsigned: { status: 'saved', number: r.number, at: r.updated_at ?? r.sent_at ?? '' } },
    });
    setShowOpen(false);
  };
  // Office: reopen a saved WDI to correct it and re-issue the reports.
  const revise = (r: SavedWdi) => {
    const d = reviseDraft(r);
    if (!d) { window.alert('This WDI has no saved app copy, so it cannot be reopened here.'); return; }
    if ((unsent || wdiUnsent) && !window.confirm('What is on this device has NOT been saved to the office. Opening this WDI replaces it. Continue?')) return;
    const saved = r.app_draft as Partial<Draft> & { sections?: Draft['sections'] };
    load({ ...freshDraft(), ...(saved.sections ? { sections: saved.sections } : {}), step: 'Customer', customer: d.customer, answers: d.answers as Draft['answers'],
      comments: d.comments, ...(d.work ? { work: d.work } : {}), brand: 'talent_pest', wdi: d.wdi });
    setShowWdis(false);
  };
  const [book, setBook] = useState<PriceBook>(emptyBook);

  useEffect(() => { if (session) loadPriceBook().then(setBook); }, [session]); // reload live prices after sign-in
  const sum = useMemo(() => totals(sections), [sections]);
  const suggestions = useMemo(() => suggest(answers), [answers]);

  // Send a signed proposal to the office; retried on sign-in, coming back online, and "Try now".
  const sending = useRef(false);
  const trySend = useCallback(async () => {
    const so = signoff;
    if (!so.signedAt || !so.customerSig || !so.repSig || !so.clientRef || so.save?.status === 'saved' || sending.current) return;
    sending.current = true;
    setSignoff({ ...so, save: { status: 'sending' } });
    try {
      const payload = buildSubmission({
        brand, customer, book, totals: sum, work, suggestions, comments, method: so.method,
        clientRef: so.clientRef, sections, answers, customerSig: so.customerSig, repSig: so.repSig, signedAt: so.signedAt,
      });
      const r = await submitProposal(payload);
      setSignoff({ ...so, save: { status: 'saved', number: r.number, emailed: r.emailed, emailNote: r.email_note, frNote: r.fr?.note, frTasks: r.fr?.task_ids?.length, frDoc: !!r.fr?.document_id } });
    } catch (e) {
      setSignoff({ ...so, save: { status: 'waiting', note: (e as Error).message } });
    } finally { sending.current = false; }
  }, [signoff, brand, customer, book, sum, work, suggestions, comments, sections, answers]);

  const saveUnsigned = useCallback(async (emailToSign = false) => {
    const so = { ...signoff, clientRef: signoff.clientRef ?? crypto.randomUUID() };
    setSignoff({ ...so, unsigned: { status: 'sending', email: emailToSign } });
    try {
      const r = await submitProposal({ ...buildSubmission({
        brand, customer, book, totals: sum, work, suggestions, comments, method: so.method,
        clientRef: so.clientRef, sections, answers, customerSig: null, repSig: null, signedAt: null,
      }), email_to_sign: emailToSign });
      setSignoff({ ...so, unsigned: { status: 'saved', number: r.number, at: new Date().toISOString(), frNote: r.fr?.note, frDoc: !!r.fr?.document_id,
        emailedTo: r.sign_emailed ? customer.email : undefined, emailNote: emailToSign ? r.sign_note : undefined } });
    } catch (e) {
      setSignoff({ ...so, unsigned: { status: 'error', note: (e as Error).message } });
    }
  }, [signoff, brand, customer, book, sum, work, suggestions, comments, sections, answers]);

  const sendWdi = useCallback(async () => {
    const w = { ...wdi, clientRef: wdi.clientRef ?? crypto.randomUUID() };
    setWdi({ ...w, send: { status: 'sending' } });
    try {
      const payload = buildWdiSubmission({ wdi: w, customer, answers, comments, book, totals: sum, work, inspector: w.revise?.inspector ?? fullName });
      const r = await submitWdi({ ...payload, app_draft: { ...payload.app_draft, sections } });
      setWdi({ ...w, send: { status: 'sent', number: r.number, at: new Date().toISOString(), emailedTo: r.draft_to ?? [], frDocs: r.fr_docs,
        note: [r.email_note, r.fr_note].filter(Boolean).join(' ') || undefined } });
    } catch (e) {
      setWdi({ ...w, send: { status: 'error', note: (e as Error).message } });
    }
  }, [wdi, customer, answers, comments, book, sum, work, fullName, sections]);

  const waiting = !!signoff.signedAt && signoff.save?.status !== 'saved' && signoff.save?.status !== 'sending';
  useEffect(() => { if (waiting && session) trySend(); }, [waiting, session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => { if (waiting) trySend(); };
    window.addEventListener('online', on); return () => window.removeEventListener('online', on);
  }, [waiting, trySend]);

  if (session === undefined) return <div className="app" />; // checking the saved login
  if (!session || !isAllowedEmail(session.user.email)) return (
    <div className="app">
      <header className="topbar"><span className="brand">Talent</span><span className="sub">Inspection &amp; Proposal</span></header>
      <div style={{ padding: '24px 16px', maxWidth: 480, margin: '0 auto' }}>
        {session && <p className="warn small">Only {ALLOWED_DOMAIN} accounts can use this app. <button className="link" onClick={() => supabase!.auth.signOut()}>Sign out</button></p>}
        <SignIn />
      </div>
    </div>
  );

  // Crew leads only close out jobs: they never see proposals, prices or costs.
  if (role === 'crew') return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Talent</span>
        <span className="sub">Job close-out</span>
        <span className="top-actions">
          <button className="top-btn" title={session.user.email} onClick={() => supabase!.auth.signOut()}>Sign out</button>
        </span>
      </header>
      <main><CloseoutScreen /></main>
      <FeedbackButton screen="Close-out" proposalRef={null} />
    </div>
  );

  // Which screen the rep is on and which proposal, sent with each feedback note.
  const fbScreen = showWdis ? 'WDIs' : showCloseout ? 'Close-out' : showJobs ? 'Jobs' : showOpen ? 'Open proposals'
    : editingMaterials ? 'Materials' : editingEducation ? 'Educational material' : editingPrices ? 'Prices'
    : wdi.on ? `WDI: ${shownStep}` : shownStep;
  const fbProposal = wdi.on ? (wdi.send?.status === 'sent' ? `WDI ${wdi.send.number}` : null)
    : signoff.save?.status === 'saved' ? signoff.save.number : signoff.unsigned?.status === 'saved' ? signoff.unsigned.number : null;
  const hideAll = () => { setEditingPrices(false); setEditingMaterials(false); setShowOpen(false); setShowJobs(false); setShowCloseout(false); setShowWdis(false); };
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Talent</span>
        <span className="sub">Inspection &amp; Proposal</span>
        <span className="top-actions">
          <button className="top-btn" onClick={startNew}>New</button>
          <button className="top-btn" onClick={() => { const v = !showOpen; hideAll(); setShowOpen(v); }}>Open</button>
          {canSeeJobs && <button className="top-btn" onClick={() => { const v = !showJobs; hideAll(); setShowJobs(v); }}>Jobs</button>}
          {canSeeJobs && <button className="top-btn" onClick={() => { const v = !showCloseout; hideAll(); setShowCloseout(v); }}>Close out</button>}
          {canSeeJobs && <button className="top-btn" onClick={() => { const v = !showWdis; hideAll(); setShowWdis(v); }}>WDIs</button>}
          {isAdmin && <button className="top-btn" onClick={() => { hideAll(); setEditingPrices(true); }}>Prices</button>}
          <button className="top-btn" title={session.user.email} onClick={() => supabase!.auth.signOut()}>Sign out</button>
        </span>
      </header>
      {showWdis ? <main><WdiList onRevise={revise} onClose={() => setShowWdis(false)} /></main>
      : showCloseout ? <main><CloseoutScreen onClose={() => setShowCloseout(false)} /></main>
      : showJobs ? <main><JobsScreen onClose={() => setShowJobs(false)} /></main>
      : showOpen ? <main><OpenProposals onOpen={reopen} onClose={() => setShowOpen(false)} /></main>
      : editingMaterials ? <main><MaterialsEditor onClose={() => setEditingMaterials(false)} /></main>
      : editingEducation ? <main><EducationEditor onClose={() => setEditingEducation(false)} /></main>
      : editingPrices ? <main><PriceEditor onClose={() => { setEditingPrices(false); loadPriceBook().then(setBook); }}
          onMaterials={() => { setEditingPrices(false); setEditingMaterials(true); }} onEducation={() => { setEditingPrices(false); setEditingEducation(true); }} /></main> : <>
      <nav className="steps">
        {steps.map((s, i) => (
          <button key={s} className={s === shownStep ? 'step active' : 'step'} onClick={() => goStep(s)}>{i + 1}. {s}</button>
        ))}
      </nav>
      <main>
        {shownStep === 'Customer' && <CustomerScreen brand={brand} onBrand={setBrand} customer={customer} onChange={setCustomer}
          hideBrand={wdi.on} top={<WdiSetup wdi={wdi} onChange={setWdi} />} />}
        {shownStep === 'NPMA-33' && <NpmaScreen wdi={wdi} onChange={setWdi} />}
        {shownStep === 'Moisture' && <MoistureScreen wdi={wdi} onChange={setWdi} answers={answers} />}
        {shownStep === 'Report' && <WdiReportScreen input={{ wdi, customer, answers, comments, book, totals: sum, work, inspector: fullName }}
          onChange={setWdi} onSend={sendWdi} onMakeProposal={() => { setWdi({ ...wdi, on: false }); setStep('Proposal'); }} />}
        {shownStep === 'Drawing' && <DrawingScreen sections={sections} setSections={setSections} />}
        {shownStep === 'Inspection' && (
          <InspectionScreen answers={answers} onChange={setAnswers} comments={comments} onComments={setComments} />
        )}
        {shownStep === 'Work' && (
          <WorkScreen book={book} totals={sum} suggestions={suggestions} work={work} onChange={setWork} />
        )}
        {shownStep === 'Proposal' && (
          <ProposalScreen plan={proposalPlan(sections, sectionIsExtra)} drawingIssues={drawIssues} brand={brand} customer={customer} book={book} totals={sum} work={work} suggestions={suggestions} answers={answers}
            comments={comments} signoff={signoff} onSignoff={setSignoff} onRetry={trySend} onSaveUnsigned={saveUnsigned} onWork={setWork} />
        )}
      </main>
      </>}
      <FeedbackButton screen={fbScreen} proposalRef={fbProposal != null ? String(fbProposal) : null} showAuthor={isAdmin} />
    </div>
  );
}
