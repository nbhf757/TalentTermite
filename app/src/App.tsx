import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DrawingScreen, { newSection, sectionIsExtra } from './screens/DrawingScreen';
import { offer3d } from './lib/crawl3d';
import DrawingBoundary from './components/DrawingBoundary';
import { crewDrawing, drawingProblems, proposalPlan, woodCounts } from './lib/crewMarks';
import { drawingForProposal, drawingTitle } from './lib/drawingImage';
import InspectionScreen from './screens/InspectionScreen';
import WorkScreen, { emptyWork, workIsSellable, type Work } from './screens/WorkScreen';
import CustomerScreen, { emptyCustomer, type Brand, type Customer } from './screens/CustomerScreen';
import ProposalScreen, { emptySignoff, type Signoff } from './screens/ProposalScreen';
import { totals, type Section } from './lib/footprint';
import type { Answers } from './lib/inspection';
import { bookFor, emptyBook, loadPriceBook, type PriceBook } from './lib/priceBook';
import { suggest } from './lib/suggestions';
import { clearDraft, loadDraft, saveDraft } from './lib/draft';
import { copyName, copyState, missingItems, type CopyOf } from './lib/duplicateProposal';
import { canSaveDraft, deleteProposalDraft, draftChanged, saveProposalDraft, type DraftRow } from './lib/proposalDrafts';
import { supabase } from './lib/supabase';
import SignIn, { ALLOWED_DOMAIN, isAllowedEmail, useSession } from './components/SignIn';
import { buildSubmission, customerScene, submitProposal } from './lib/submit';
import PriceEditor from './screens/PriceEditor';
import OutsideProposals from './components/OutsideProposals';
import OpenProposals from './screens/OpenProposals';
import MaterialsEditor from './screens/MaterialsEditor';
import EducationEditor from './screens/EducationEditor';
import type { OpenRow } from './lib/openProposals';
import { emptyWdi, wdiSteps, type Wdi } from './lib/wdi';
import { buildWdiSubmission, reviseDraft, submitWdi, type SavedWdi } from './lib/wdiSubmit';
import WdiList from './screens/WdiList';
import { MoistureScreen, NpmaScreen, WdiAgent, WdiSetup } from './screens/WdiForms';
import WdiReportScreen from './screens/WdiReportScreen';
import FeedbackButton from './components/FeedbackButton';
import { usePastWork } from './lib/pastWork';
import { checkFor, homeKey, isTester, readPhotos, type CheckState } from './lib/photoInspection';
import { ensureUploaded } from './lib/repPhotos';
import ScheduleScreen from './screens/ScheduleScreen';
import BoardScreen from './screens/BoardScreen';
import NewLeads from './screens/NewLeads';
import CallList from './screens/CallList';
import { hasCallList } from './lib/callList';
import SalesScreen from './screens/SalesScreen';
import LeadsBySource from './screens/LeadsBySource';
import PestHome from './screens/PestHome';
import AgentHome from './screens/AgentHome';
import PestLeads from './screens/PestLeads';
import ServiceScreen from './screens/ServiceScreen';
import PestOffice from './screens/PestOffice';
import { myPestTech } from './lib/pest';
import MarginScreen from './screens/MarginScreen';
import CrewGameScreen from './screens/CrewGameScreen';
import CrewLeadHome from './screens/CrewLeadHome';
import { myCrew } from './lib/crewGame';
import OwnersScreen from './screens/OwnersScreen';
import OwnerHome from './screens/OwnerHome';
import ProcessMapScreen from './screens/ProcessMapScreen';
import MonthStrip from './components/MonthStrip';
import SearchPanel from './components/SearchPanel';
import HelpPanel from './components/HelpPanel';
import WhatsNew from './components/WhatsNew';
import { barTabs, splitForPhone, startView, tabsFor, type View } from './lib/nav';
import type { Appointment } from './lib/schedule';
import UpdateBanner from './components/UpdateBanner';
import ShieldLogo from './components/ShieldLogo';
import NavIcon from './components/NavIcon';
import { countFollowUps } from './lib/followups';
import '@fontsource-variable/inter';
import './App.css';
import './theme.css';

const STEPS = ['Customer', 'Drawing', 'Inspection', 'Work', 'Proposal'] as const;
type Step = (typeof STEPS)[number] | 'NPMA-33' | 'Moisture' | 'Report';

type Draft = {
  step: Step; sections: Section[]; answers: Answers; comments: string; work: Work;
  brand: Brand; customer: Customer; signoff: Signoff; wdi: Wdi;
  cloud?: Cloud; // saved as a draft in Open (Tyler 2026-12-14)
  copyOf?: CopyOf; // this is a copy of that proposal or draft, not saved yet (Nathan 2026-12-23)
};
type Cloud = { id: string; status: 'saving' | 'saved' | 'error'; at?: string; snap?: string; note?: string };
/** What a draft holds, as text, to tell whether anything changed since it was saved. */
const snapOf = (d: Pick<Draft, 'sections' | 'answers' | 'comments' | 'work' | 'brand' | 'customer'>) =>
  JSON.stringify([d.sections, d.answers, d.comments, d.work, d.brand, d.customer]);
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
  const [copyOf, setCopyOf] = useState<CopyOf | undefined>(init.copyOf);
  const [wdi, setWdi] = useState<Wdi>({ ...emptyWdi(), ...init.wdi });
  const [cloud, setCloud] = useState<Cloud | undefined>(init.cloud);
  const [fullName, setFullName] = useState('');
  const session = useSession();
  const [isAdmin, setIsAdmin] = useState(false);
  const [role, setRole] = useState('');
  const [crewLead, setCrewLead] = useState<string | null>(null); // crew game: the crew this user leads, if any
  const [isOwner, setIsOwner] = useState(false); // Owners tab: the database decides (public.owners), not the role
  const [priceEditor, setPriceEditor] = useState(false); // Prices tab beyond admins (public.price_editors, e.g. Lindsey)
  const [serviceFirst, setServiceFirst] = useState(true); // service_managers.start_here (Ian yes, Lindsey no)
  const [serviceManager, setServiceManager] = useState(false); // Service tab (public.service_managers, e.g. Ian)
  const [homeUser, setHomeUser] = useState(false); // Nathan's home screen (public.home_users)
  const [callList, setCallList] = useState(false); // Calls tab (Nathan 2026-12-29)
  const [agentRep, setAgentRep] = useState(false); // rep who also has an agent list (public.agent_reps, e.g. Jared)
  const [processMap, setProcessMap] = useState(false); // process map viewers (public.process_map_viewers)
  const [pestLead, setPestLead] = useState(false); // pest lead (Mike Lemley) sees every tech (public.pest_techs.is_lead)
  // Main tabs (Nathan 2026-12-10, layout from Heartwood Stringline). A refresh keeps the tab you were on.
  const [view, setViewRaw] = useState<View | null>(null);
  const [sub, setSub] = useState<'materials' | 'education' | null>(null); // pages under Prices
  const [panel, setPanel] = useState<{ kind: 'search' } | { kind: 'help'; q?: string } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [fuCount, setFuCount] = useState(0); // follow-up drafts waiting, shown on a rep's Open tab
  useEffect(() => { if (session && role === 'rep') countFollowUps().then(setFuCount); }, [session, role, view]);
  useEffect(() => { // the list tells the tab as drafts are sent or skipped
    const on = (e: Event) => setFuCount((e as CustomEvent<number>).detail);
    window.addEventListener('talent-followups', on); return () => window.removeEventListener('talent-followups', on);
  }, []);
  const setView = (v: View) => { setViewRaw(v); setSub(null); setMoreOpen(false); sessionStorage.setItem('talent_view', v); window.scrollTo(0, 0); };
  useEffect(() => {
    if (!session || !supabase) { setIsAdmin(false); setRole(''); setCrewLead(null); setIsOwner(false); setPriceEditor(false); setServiceManager(false); setProcessMap(false); setCallList(false); return; }
    Promise.all([
      supabase.from('profiles').select('role, full_name').eq('id', session.user.id).maybeSingle(),
      supabase.rpc('is_owner'),
      myCrew(),
      supabase.rpc('can_edit_prices'),
      myPestTech(),
      supabase.rpc('is_service_manager'),
      supabase.rpc('service_access'),
      supabase.rpc('is_home_user'),
      supabase.rpc('my_agent_rep'),
      supabase.rpc('is_process_map_viewer'),
      hasCallList(),
    ]).then(([{ data }, own, lead, pe, pt, sm, sa, hu, ar, pm, calls]) => {
      setCallList(calls);
      setPestLead(!!pt?.lead);
      const r = data?.role ?? '';
      const o = own.data === true;
      const p = pe.data === true;
      const svc = sm.data === true;
      const svcFirst = (sa.data as { start_here?: boolean } | null)?.start_here !== false;
      setServiceManager(svc); setServiceFirst(svcFirst);
      const home = hu.data === true; setHomeUser(home);
      const agentR = typeof ar.data === 'string' && ar.data !== ''; setAgentRep(agentR);
      const map = pm.data === true; setProcessMap(map);
      setRole(r); setFullName(data?.full_name ?? ''); setIsAdmin(r === 'admin'); setIsOwner(o); setCrewLead(lead); setPriceEditor(p);
      setViewRaw(v => v ?? startView(r, sessionStorage.getItem('talent_view'), { crewLead: !!lead, owner: o, priceEditor: p, serviceManager: svc, serviceFirst: svcFirst, home, agentRep: agentR, processMap: map, callList: calls }));
    });
  }, [session]);
  // Search: Ctrl+K or Cmd+K, or / when not typing in a box.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); setPanel({ kind: 'search' }); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    saveDraft<Draft>({ step, sections, answers, comments, work, brand, customer, signoff, wdi, cloud, copyOf });
  }, [step, sections, answers, comments, work, brand, customer, signoff, wdi, cloud, copyOf]);

  // WDI: always Talent Pest Control; the inspector's license fills in from the settings by name.
  useEffect(() => { if (wdi.on && brand !== 'talent_pest') setBrand('talent_pest'); }, [wdi.on, brand]);
  // Nathan 2026-12-15: fill it automatically. The last license this inspector used on this device wins, then the
  // settings list matched on first and last name (so "Bill Rodriguez" vs "William Rodriguez" style typos still match).
  const licKey = `talent.wdiLicense.${fullName.toLowerCase()}`;
  useEffect(() => { if (fullName && wdi.license.trim() && !wdi.revise) try { localStorage.setItem(licKey, wdi.license.trim()); } catch { /* storage blocked */ } }, [licKey, fullName, wdi.license, wdi.revise]);
  useEffect(() => {
    if (!wdi.on || wdi.license || !fullName) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(licKey); } catch { /* storage blocked */ }
    if (saved) { setWdi(w => (w.license ? w : { ...w, license: saved! })); return; }
    if (!supabase) return;
    supabase.from('app_settings').select('value').eq('key', 'wdi_licenses').maybeSingle().then(({ data }) => {
      const lic = (data?.value as { licenses?: Record<string, string> } | undefined)?.licenses ?? {};
      const words = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean);
      const me = words(fullName);
      const hit = Object.entries(lic).find(([n]) => n.toLowerCase() === fullName.toLowerCase())
        ?? Object.entries(lic).find(([n]) => { const w = words(n); return w[w.length - 1] === me[me.length - 1] && (w[0] === me[0] || w[0]?.[0] === me[0]?.[0]); });
      if (hit) setWdi(w => (w.license ? w : { ...w, license: hit[1] }));
    });
  }, [wdi.on, wdi.license, fullName, licKey]);
  const steps: readonly Step[] = wdi.on ? wdiSteps(wdi.kind) : STEPS;
  // Safeguard (Nathan 2026-12-04): a drawn crawl space needs its door marked before the rep goes past the drawing.
  const drawIssues = useMemo(() => drawingProblems(sections), [sections]);
  const goStep = (s: Step) => {
    const d = steps.indexOf('Drawing' as Step);
    if (d >= 0 && steps.indexOf(s) > d && drawIssues.length) { setStep('Drawing'); window.alert(drawIssues.join('\n')); return; }
    setStep(s);
  };
  const shownStep: Step = steps.includes(step) ? step : 'Customer';

  const snap = useMemo(() => snapOf({ sections, answers, comments, work, brand, customer }), [sections, answers, comments, work, brand, customer]);
  const draftSafe = cloud?.status === 'saved' && !draftChanged(snap, cloud.snap);
  const unsent = (signoff.signedAt && signoff.save?.status !== 'saved')
    || (!signoff.signedAt && signoff.unsigned?.status !== 'saved' && !draftSafe && (work.lines.length > 0 || sections.some(x => x.walls.length > 0)));
  const load = (d: Draft) => {
    setStep(d.step); setSections(d.sections); setAnswers(d.answers); setComments(d.comments);
    setWork(d.work); setBrand(d.brand); setCustomer(d.customer); setSignoff(d.signoff); setWdi({ ...emptyWdi(), ...d.wdi }); setCloud(d.cloud); setCopyOf(d.copyOf);
  };
  // Save draft (Tyler 2026-12-14): keep the proposal at any step, e.g. the drawing before the inspection. Nothing is sent anywhere.
  const saveCloudDraft = async () => {
    if (!canSaveDraft(customer)) { window.alert('Add the customer\'s name or address first, so you can find the draft later.'); return; }
    const id = cloud?.id ?? crypto.randomUUID(), at = snap;
    setCloud({ id, status: 'saving', at: cloud?.at, snap: cloud?.snap });
    try {
      const w = await withRepPhotos().catch(() => work); // photos that can't upload yet stay on this iPad
      await saveProposalDraft(id, customer, shownStep, { step: shownStep, sections, answers, comments, work: w, brand, customer, copyOf });
      setCloud({ id, status: 'saved', at: new Date().toISOString(), snap: at });
    } catch (e) {
      setCloud({ id, status: 'error', note: navigator.onLine ? (e as Error).message : 'No signal. It is still on this device; try again when you have signal.' });
    }
  };
  // Once the real proposal is saved or signed, the draft is not needed.
  const dropCloudDraft = () => { if (cloud?.id) { deleteProposalDraft(cloud.id).catch(() => { /* only clutter */ }); setCloud(undefined); } };
  // Continue a saved draft.
  const openDraft = (r: DraftRow) => {
    if (unsent && !window.confirm('The proposal on this device has NOT been saved. Opening this draft replaces it. Continue?')) return;
    const d = { ...freshDraft(), ...(r.app_draft as Partial<Draft>), signoff: emptySignoff(), wdi: emptyWdi() };
    load({ ...d, cloud: { id: r.id, status: 'saved', at: r.updated_at, snap: snapOf(d) } });
    setView('proposal');
  };
  const wdiUnsent = wdi.on && !!wdi.kind && wdi.send?.status !== 'sent';
  const startNew = () => {
    if (!window.confirm(wdiUnsent
      ? 'This WDI inspection has NOT been sent. Clearing it loses it. Start over anyway?'
      : unsent
      ? 'This proposal has NOT been saved to the office. Clearing it loses it. Start a new proposal anyway? (Use "Save draft" at the bottom of any step to keep it.)'
      : 'Start a new proposal? The current one will be cleared from this device.')) return;
    clearDraft(); load(freshDraft()); setView('proposal');
  };
  // Start a new proposal for a customer (from My schedule or a FieldRoutes search). Asks first if the current one is unsaved.
  const startFor = (c: Customer, note?: string) => {
    if ((wdiUnsent || unsent) && !window.confirm(`The proposal on this device has NOT been saved to the office. Start a new one for ${[c.first_name, c.last_name].filter(Boolean).join(' ') || 'this customer'} anyway? (Use "Save draft" at the bottom of any step to keep it.)`)) return;
    clearDraft(); load({ ...freshDraft(), customer: { ...emptyCustomer(), ...c }, comments: note ?? '' }); setView('proposal');
  };
  const startFromAppointment = (a: Appointment) => startFor(a.customer);
  // Reopen a saved, unsigned proposal so the customer can sign it. Saving or signing updates the same proposal.
  const reopen = (r: OpenRow) => {
    if (unsent && !window.confirm('The proposal on this device has NOT been saved to the office. Opening another one replaces it. Continue?')) return;
    const d = r.app_draft as Partial<Draft>;
    load({
      ...freshDraft(), ...d, step: 'Proposal', wdi: emptyWdi(),
      signoff: { ...emptySignoff(), clientRef: r.client_ref ?? undefined, unsigned: { status: 'saved', number: r.number, at: r.updated_at ?? r.sent_at ?? '' } },
    });
    setView('proposal');
  };
  // Copy a whole saved proposal to change something (Nathan 2026-12-23). No clientRef, so it saves as a new number.
  // Saved drafts too (Tyler 2026-12-23: draft the full scope, then copy it and take items off).
  const startCopy = (appDraft: Record<string, unknown> | null, from: CopyOf) => {
    if (!appDraft) return;
    if ((wdiUnsent || unsent) && !window.confirm(`The proposal on this device has NOT been saved to the office. Making a copy of ${copyName(from)} replaces it. Continue? (Use "Save draft" at the bottom of any step to keep it.)`)) return;
    clearDraft(); load({ ...freshDraft(), ...(copyState(appDraft) as Partial<Draft>), step: 'Work', copyOf: from });
    setView('proposal');
  };
  const duplicate = (r: OpenRow) => startCopy(r.app_draft, r.number);
  const duplicateDraft = (r: DraftRow) => startCopy(r.app_draft, 'draft');
  // Office: reopen a saved WDI to correct it and re-issue the reports.
  const revise = (r: SavedWdi) => {
    const d = reviseDraft(r);
    if (!d) { window.alert('This WDI has no saved app copy, so it cannot be reopened here.'); return; }
    if ((unsent || wdiUnsent) && !window.confirm('What is on this device has NOT been saved to the office. Opening this WDI replaces it. Continue?')) return;
    const saved = r.app_draft as Partial<Draft> & { sections?: Draft['sections'] };
    load({ ...freshDraft(), ...(saved.sections ? { sections: saved.sections } : {}), step: 'Customer', customer: d.customer, answers: d.answers as Draft['answers'],
      comments: d.comments, ...(d.work ? { work: d.work } : {}), brand: 'talent_pest', wdi: d.wdi });
    setView('proposal');
  };
  const [rawBook, setBook] = useState<PriceBook>(emptyBook);
  // Real estate prices on a WDI and on a repair proposal paid at closing (Nathan 2026-12-15).
  const book = useMemo(() => bookFor(rawBook, wdi.on || !!work.closing), [rawBook, wdi.on, work.closing]);

  const lostItems = useMemo(() => missingItems(work.lines, rawBook.items.map(i => i.id)), [work.lines, rawBook]);

  useEffect(() => { if (session) loadPriceBook().then(setBook); }, [session]); // reload live prices after sign-in
  const sum = useMemo(() => ({ ...totals(sections), counts: woodCounts(sections) }), [sections]);
  // On a slab home (slab drawn, no crawl space or basement), crawl findings are worded for the foundation (Ricky 2026-12-28).
  const slab = useMemo(() => sections.some(s => s.includeInTotals && s.areaType === 'slab') && !sections.some(s => s.includeInTotals && (s.areaType === 'crawlspace' || s.areaType === 'basement')), [sections]);
  const suggestions = useMemo(() => suggest(answers, { slab }), [answers, slab]);

  // The rep's photos for the customer upload before anything is sent; the paths are saved with the work.
  const workRef = useRef(work); workRef.current = work;
  const withRepPhotos = useCallback(async () => {
    const w = workRef.current, up = await ensureUploaded(w.repPhotos);
    if (up === w.repPhotos) return w;
    const next = { ...w, repPhotos: up };
    setWork(next); return next;
  }, []);

  // Photos draft the inspection (Nathan 2026-12-24). Runs here, not on the step, so the rep can keep working while it reads.
  const home = homeKey(customer.address, customer.city);
  const homeRef = useRef(home); homeRef.current = home;
  const [reads, setReads] = useState<{ home: string; state: CheckState }>({ home: '', state: { status: 'idle' } });
  const readState: CheckState = reads.home === home ? reads.state : { status: 'idle' };
  const photoTester = isTester(session?.user.email); // a draft they made can be opened by someone else, who sees no check
  const photoCheck = photoTester ? checkFor(work.photoCheck, customer.address, customer.city) : undefined;
  const readHomePhotos = useCallback(async () => {
    const h = homeRef.current, put = (state: CheckState) => setReads(r => (state.status === 'reading' || r.home === h ? { home: h, state } : r));
    put({ status: 'reading' });
    try {
      const c = await readPhotos(customer.address, customer.city);
      // The rep may have moved on to another customer while this ran.
      if (homeRef.current === h) setWork(w => ({ ...w, photoCheck: { ...c, ok: checkFor(w.photoCheck, customer.address, customer.city)?.ok } }));
      put({ status: 'idle' });
    } catch (e) { put({ status: 'error', note: (e as Error).message }); }
  }, [customer.address, customer.city]);
  // Never read for this proposal? Read once from the Work step on, so the check is ready before the proposal is shown or sent.
  const autoRead = photoTester && (step === 'Work' || step === 'Proposal') && !wdi.on && !!session && !!customer.address.trim() && !photoCheck && reads.home !== home
    && !signoff.signedAt && signoff.unsigned?.status !== 'saved' && Object.keys(answers).some(k => k.startsWith('crawl_') && answers[k].value !== 'Not inspected');
  useEffect(() => { if (autoRead) readHomePhotos(); }, [autoRead, readHomePhotos]);

  // Send a signed proposal to the office; retried on sign-in, coming back online, and "Try now".
  const photos = usePastWork(); // past-work photos synced from SharePoint (Nathan 2026-12-10)
  const sending = useRef(false);
  const trySend = useCallback(async () => {
    const so = signoff;
    if (!so.signedAt || !so.customerSig || !so.repSig || !so.clientRef || so.save?.status === 'saved' || sending.current) return;
    sending.current = true;
    setSignoff({ ...so, save: { status: 'sending' } });
    try {
      const work = await withRepPhotos(); // the rep's photos upload first, or this waits for signal (Nathan 2026-12-15)
      const payload = buildSubmission({
        brand, customer, book, totals: sum, work, suggestions, comments, method: so.method,
        clientRef: so.clientRef, sections, answers, customerSig: so.customerSig, repSig: so.repSig, signedAt: so.signedAt, customerPrintName: so.customerPrintName, ack: !!(so.ackStatement && so.ackCancel), photos,
        crawl3d: await customerScene({ brand, customer, book, totals: sum, work, suggestions, comments, method: so.method, sections, answers }),
      });
      const r = await submitProposal({ ...payload, drawing_image: await drawingForProposal(crewDrawing(sections, sectionIsExtra), drawingTitle(customer, fullName)) });
      setSignoff({ ...so, save: { status: 'saved', number: r.number, emailed: r.emailed, emailNote: r.email_note, frNote: r.fr?.note, frTasks: r.fr?.task_ids?.length, frDoc: !!r.fr?.document_id } });
      dropCloudDraft();
    } catch (e) {
      setSignoff({ ...so, save: { status: 'waiting', note: (e as Error).message } });
    } finally { sending.current = false; }
  }, [signoff, brand, customer, book, sum, work, suggestions, comments, sections, answers, photos, cloud]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveUnsigned = useCallback(async (emailToSign = false) => {
    const so = { ...signoff, clientRef: signoff.clientRef ?? crypto.randomUUID() };
    setSignoff({ ...so, unsigned: { status: 'sending', email: emailToSign } });
    try {
      const work = await withRepPhotos();
      const r = await submitProposal({ ...buildSubmission({
        brand, customer, book, totals: sum, work, suggestions, comments, method: so.method,
        clientRef: so.clientRef, sections, answers, customerSig: null, repSig: null, signedAt: null, photos,
        crawl3d: await customerScene({ brand, customer, book, totals: sum, work, suggestions, comments, method: so.method, sections, answers }),
      }), email_to_sign: emailToSign, drawing_image: await drawingForProposal(crewDrawing(sections, sectionIsExtra), drawingTitle(customer, fullName)) });
      setSignoff({ ...so, unsigned: { status: 'saved', number: r.number, at: new Date().toISOString(), frNote: r.fr?.note, frDoc: !!r.fr?.document_id,
        emailedTo: r.sign_emailed ? customer.email : undefined, emailNote: emailToSign ? r.sign_note : undefined } });
      dropCloudDraft();
    } catch (e) {
      setSignoff({ ...so, unsigned: { status: 'error', note: (e as Error).message } });
    }
  }, [signoff, brand, customer, book, sum, work, suggestions, comments, sections, answers, photos, cloud]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendWdi = useCallback(async () => {
    const w = { ...wdi, clientRef: wdi.clientRef ?? crypto.randomUUID() };
    setWdi({ ...w, send: { status: 'sending' } });
    try {
      const work = await withRepPhotos();
      const payload = buildWdiSubmission({ wdi: w, customer, answers, comments, book, totals: sum, work, photos, inspector: w.revise?.inspector ?? fullName, plan: proposalPlan(sections, sectionIsExtra) });
      const r = await submitWdi({ ...payload, app_draft: { ...payload.app_draft, sections } });
      setWdi({ ...w, send: { status: 'sent', number: r.number, at: new Date().toISOString(), emailedTo: r.draft_to ?? [], frDocs: r.fr_docs,
        note: [r.email_note, r.fr_note].filter(Boolean).join(' ') || undefined } });
    } catch (e) {
      setWdi({ ...w, send: { status: 'error', note: (e as Error).message } });
    }
  }, [wdi, customer, answers, comments, book, sum, fullName, sections, photos, withRepPhotos]);

  const waiting = !!signoff.signedAt && signoff.save?.status !== 'saved' && signoff.save?.status !== 'sending';
  useEffect(() => { if (waiting && session) trySend(); }, [waiting, session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => { if (waiting) trySend(); };
    window.addEventListener('online', on); return () => window.removeEventListener('online', on);
  }, [waiting, trySend]);

  if (session === undefined) return <div className="app" />; // checking the saved login
  if (!session || !isAllowedEmail(session.user.email)) return (
    <div className="app">
      <header className="topbar"><span className="brand"><ShieldLogo />Talent</span><span className="sub">Inspection &amp; Proposal</span></header>
      <div style={{ padding: '24px 16px', maxWidth: 480, margin: '0 auto' }}>
        {session && <p className="warn small">Only {ALLOWED_DOMAIN} accounts can use this app. <button className="link" onClick={() => supabase!.auth.signOut()}>Sign out</button></p>}
        <SignIn />
      </div>
    </div>
  );

  // Crew leads see one page: their crew's game (points, never dollars) and where they stand against the other crews.
  // No tabs, no proposals, prices or costs (Nathan 2026-12-14: "as simple as absolutely possible"; close-out lives in FieldRoutes).
  if (role === 'crew') return (
    <div className="app">
      <header className="topbar">
        <span className="brand"><ShieldLogo />Talent</span>
        <span className="sub">My crew</span>
        <span className="top-actions">
          <button className="top-btn" title={session.user.email} onClick={() => supabase!.auth.signOut()}>Sign out</button>
        </span>
      </header>
      <UpdateBanner />
      <main><CrewLeadHome /></main>
      <FeedbackButton screen="My crew" proposalRef={null} />
    </div>
  );

  // Pest techs see one page too (Nathan 2026-12-15): "I saw something" with crawl/attic prompts, today's homes, and the
  // scoreboard (own numbers + rank; the pest lead sees everyone and can open any tech's day).
  if (role === 'pest') return (
    <div className="app">
      <header className="topbar">
        <span className="brand"><ShieldLogo />Talent</span>
        <span className="sub">Pest</span>
        <span className="top-actions">
          <button className="top-btn" title={session.user.email} onClick={() => supabase!.auth.signOut()}>Sign out</button>
        </span>
      </header>
      <UpdateBanner />
      <main><PestHome canPick={pestLead} /></main>
      <FeedbackButton screen="Pest" proposalRef={null} />
    </div>
  );

  // Corry and Jared (Nathan 2026-12-16): their own new real estate agent list and nothing else for now.
  if (role === 'agent') return (
    <div className="app">
      <header className="topbar">
        <span className="brand"><ShieldLogo />Talent</span>
        <span className="sub">My agents</span>
        <span className="top-actions">
          <button className="top-btn" title={session.user.email} onClick={() => supabase!.auth.signOut()}>Sign out</button>
        </span>
      </header>
      <UpdateBanner />
      <main><AgentHome /></main>
      <FeedbackButton screen="My agents" proposalRef={null} />
    </div>
  );

  // Which screen the rep is on and which proposal, sent with each feedback note.
  const v: View = view ?? 'proposal';
  const fbScreen = v === 'home' ? 'Home' : v === 'calls' ? 'Calls' : v === 'map' ? 'Process map' : v === 'agents' ? 'My agents' : v === 'crew' ? 'Crews' : v === 'pest' ? 'Pest techs' : v === 'service' ? 'Service' : v === 'board' ? 'Schedule board' : v === 'sales' ? 'Sales reps' : v === 'wdis' ? 'WDIs' : v === 'open' ? 'Open proposals'
    : v === 'schedule' ? 'Schedule' : v === 'owners' ? 'Owners' : sub === 'materials' ? 'Materials' : sub === 'education' ? 'Educational material' : v === 'prices' ? 'Prices'
    : wdi.on ? `WDI: ${shownStep}` : shownStep;
  const fbProposal = wdi.on ? (wdi.send?.status === 'sent' ? `WDI ${wdi.send.number}` : null)
    : signoff.save?.status === 'saved' ? signoff.save.number : signoff.unsigned?.status === 'saved' ? signoff.unsigned.number : null;
  const allTabs = tabsFor(role, { crewLead: !!crewLead, owner: isOwner, priceEditor, serviceManager, serviceFirst, home: homeUser, agentRep, processMap, callList });
  const tabs = barTabs(allTabs);
  const phone = splitForPhone(tabs);
  const canPrices = allTabs.some(t => t.view === 'prices');
  const openEducation = () => { setView('prices'); setSub('education'); };
  const back = () => setView(role === 'rep' ? 'schedule' : 'proposal');
  const si = steps.indexOf(shownStep);
  const signOut = () => supabase!.auth.signOut();
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand"><ShieldLogo />Talent</span>
        <span className="sub">{v === 'proposal' || v === 'prices' ? 'Inspection & Proposal' : tabs.find(t => t.view === v)?.label ?? 'Inspection & Proposal'}</span>
        <span className="top-actions">
          <button className="top-btn" onClick={() => setPanel({ kind: 'search' })} title="Search proposals, WDIs, customers and Help (Ctrl+K)" aria-label="Search"><NavIcon view="search" size={16} /><span className="wide-only"> Search</span></button>
          <button className="top-btn" onClick={() => setPanel({ kind: 'help' })} aria-label="Help"><NavIcon view="help" size={16} /><span className="wide-only"> Help</span></button>
          {canPrices && <button className={`top-btn${v === 'prices' && sub !== 'education' ? ' on' : ''}`} onClick={() => setView('prices')} title="Price book" aria-label="Price book"><NavIcon view="prices" size={16} /><span className="wide-only"> Price book</span></button>}
          {isAdmin && <button className={`top-btn${v === 'prices' && sub === 'education' ? ' on' : ''}`} onClick={openEducation} title="Educational material attached to proposals" aria-label="Educational material"><NavIcon view="education" size={16} /><span className="wide-only"> Education</span></button>}
          <button className="top-btn" onClick={startNew}>+ New</button>
          <button className="top-btn wide-only" title={session.user.email} onClick={signOut}>Sign out</button>
        </span>
      </header>
      <UpdateBanner />
      <nav className="tabbar" aria-label="Main">
        {tabs.map(t => (
          <button key={t.view} className={`tabbar-btn${v === t.view ? ' active' : ''}${phone.more.some(m => m.view === t.view) ? ' in-more' : ''}`} onClick={() => setView(t.view)}>
            <span className="tb-ic" aria-hidden="true"><NavIcon view={t.view} />{t.view === 'open' && fuCount > 0 && <span className="tb-count">{fuCount}</span>}</span><span>{t.label}</span>
          </button>
        ))}
        {phone.more.length > 0 && (
          <button className={`tabbar-btn more-btn${phone.more.some(m => m.view === v) ? ' active' : ''}`} onClick={() => setMoreOpen(!moreOpen)}>
            <span className="tb-ic" aria-hidden="true"><NavIcon view="more" /></span><span>More</span>
          </button>
        )}
      </nav>
      {moreOpen && (
        <div className="overlay" onClick={() => setMoreOpen(false)}>
          <div className="sheet more-sheet" onClick={e => e.stopPropagation()}>
            {phone.more.map(t => <button key={t.view} className="result" onClick={() => setView(t.view)}><strong className="more-item"><NavIcon view={t.view} /> {t.label}</strong></button>)}
          </div>
        </div>
      )}
      {v === 'home' && homeUser ? <main><OwnerHome /></main>
      : v === 'schedule' ? <main><ScheduleScreen myId={session.user.id} role={role} onStart={startFromAppointment} /></main>
      : v === 'calls' && callList ? <main><CallList /></main>
      : v === 'agents' && agentRep ? <main><AgentHome /></main>
      : v === 'wdis' ? <main><WdiList onRevise={revise} onClose={back} /></main>
      : v === 'board' ? <main><BoardScreen role={role} onClose={back} /></main>
      : v === 'crew' ? <main>{['admin', 'manager', 'office'].includes(role) ? <CrewGameScreen canPickCrew /> : <CrewLeadHome />}</main>
      : v === 'sales' ? <main><SalesScreen onClose={back}
          openList={<><MonthStrip myId={session.user.id} /><OpenProposals onOpen={reopen} onDuplicate={duplicate} onOpenDraft={openDraft} onDuplicateDraft={duplicateDraft} /><OutsideProposals /></>}
          techLeads={<PestLeads />}
          newLeads={<NewLeads canSeeNumbers={['admin', 'manager'].includes(role)} />}
          leads={['admin', 'manager'].includes(role) ? <LeadsBySource canEditSpend={role === 'admin'} /> : undefined} /></main>
      : v === 'pest' ? <main><PestOffice onClose={back} /></main>
      : v === 'service' && allTabs.some(t => t.view === 'service') ? <main><ServiceScreen /></main>
      : v === 'map' && processMap ? <main className="pm-main"><ProcessMapScreen /></main>
      : v === 'margin' ? <main><MarginScreen onClose={back} userId={session.user.id} /></main>
      : v === 'owners' && isOwner ? <main><OwnersScreen onClose={back} /></main>
      : v === 'open' ? <main><MonthStrip myId={session.user.id} /><OpenProposals onOpen={reopen} onDuplicate={duplicate} onOpenDraft={openDraft} onDuplicateDraft={duplicateDraft} onClose={back} /></main>
      : v === 'prices' && sub === 'materials' ? <main><MaterialsEditor onClose={() => setSub(null)} /></main>
      : v === 'prices' && sub === 'education' ? <main><EducationEditor onClose={() => setSub(null)} /></main>
      : v === 'prices' ? <main><PriceEditor onClose={() => { loadPriceBook().then(setBook); back(); }}
          onMaterials={isAdmin ? () => setSub('materials') : undefined} onEducation={isAdmin ? () => setSub('education') : undefined} /></main> : <>
      <nav className="steps">
        {steps.map((s, i) => (
          <button key={s} className={s === shownStep ? 'step active' : 'step'} onClick={() => goStep(s)}>{i + 1}. {s}</button>
        ))}
      </nav>
      <main>
        {copyOf && !wdi.on && !signoff.signedAt && signoff.unsigned?.status !== 'saved' && (
          <div className="copy-note small" role="status">
            <strong>Copy of {copyName(copyOf)}.</strong> Change what you need, then save, email or sign it on the Proposal step. It gets its own number, and {copyName(copyOf)} stays as it is. Taking work off? Its marks stay on the drawing until you delete them there.
            {lostItems > 0 && <div className="warn-text">{lostItems} work item{lostItems === 1 ? '' : 's'} on {copyName(copyOf)} {lostItems === 1 ? 'is' : 'are'} no longer in the price book and did not carry over. Check the work before you send it.</div>}
          </div>
        )}
        {shownStep === 'Customer' && <CustomerScreen brand={brand} onBrand={setBrand} customer={customer} onChange={setCustomer}
          hideBrand={wdi.on} top={<WdiSetup wdi={wdi} onChange={setWdi} />}
          afterAddress={<WdiAgent wdi={wdi} onChange={setWdi} frId={customer.fr_customer_id} address={customer.address} />} />}
        {shownStep === 'NPMA-33' && <NpmaScreen wdi={wdi} onChange={setWdi} />}
        {shownStep === 'Moisture' && <MoistureScreen wdi={wdi} onChange={setWdi} answers={answers} />}
        {shownStep === 'Report' && <WdiReportScreen input={{ wdi, customer, answers, comments, book, totals: sum, work, inspector: fullName, plan: proposalPlan(sections, sectionIsExtra) }}
          onChange={setWdi} onSend={sendWdi} onDrawing={() => setStep('Drawing')}
          // Repairs from a WDI are real estate work: RE prices, due at closing, no down payment (Nathan 2026-12-15).
          onMakeProposal={() => { setWdi({ ...wdi, on: false }); setWork({ ...work, closing: true, down: {} }); setStep('Proposal'); }} />}
        {shownStep === 'Drawing' && <DrawingBoundary><DrawingScreen sections={sections} setSections={setSections} customer={customer} rep={fullName} /></DrawingBoundary>}
        {shownStep === 'Inspection' && (
          <InspectionScreen answers={answers} onChange={setAnswers} comments={comments} onComments={setComments}
            photoDraft={wdi.on || !photoTester ? undefined : { check: photoCheck, state: readState, canRead: !!customer.address.trim(), onRead: readHomePhotos }} />
        )}
        {shownStep === 'Work' && (
          <WorkScreen book={book} totals={sum} suggestions={suggestions} work={work} onChange={setWork} photos={photos} extrasFor={wdi.on ? 'pre-listing report' : 'proposal'}
            property={{ address: customer.address, city: customer.city }} spotsFrom={!wdi.on && offer3d(sections, workIsSellable(work, book, sum).quote.total) ? sections : undefined} />
        )}
        {shownStep === 'Proposal' && (
          <ProposalScreen sections={sections} photoCheck={photoCheck} photoState={readState} onReadPhotos={readHomePhotos} onInspection={() => goStep('Inspection')} photos={photos} plan={proposalPlan(sections, sectionIsExtra)} drawingIssues={drawIssues} brand={brand} customer={customer} book={book} totals={sum} work={work} suggestions={suggestions} answers={answers}
            comments={comments} signoff={signoff} onSignoff={setSignoff} onRetry={trySend} onSaveUnsigned={saveUnsigned} onWork={setWork} />
        )}
        <div className={si < steps.length - 1 ? 'step-foot pinned' : 'step-foot'}>
          <button disabled={si <= 0} onClick={() => goStep(steps[si - 1])}>Back</button>
          {!wdi.on && !signoff.signedAt && signoff.unsigned?.status !== 'saved' && (
            <span className="draft-save">
              <button disabled={cloud?.status === 'saving'} onClick={saveCloudDraft} title="Keep it in Open to finish later. Nothing goes to the customer or FieldRoutes.">
                {cloud?.status === 'saving' ? 'Saving…' : draftSafe ? 'Draft saved ✓' : 'Save draft'}
              </button>
              {cloud?.status === 'error' && <span className="small warn"> {cloud.note}</span>}
            </span>
          )}
          {si < steps.length - 1 && <button className="primary" onClick={() => goStep(steps[si + 1])}>Next: {steps[si + 1]}</button>}
        </div>
      </main>
      </>}
      {panel?.kind === 'search' && <SearchPanel role={role} onClose={() => setPanel(null)} onTab={setView}
        onHelp={q => setPanel({ kind: 'help', q })} onReopen={reopen} onDuplicate={duplicate} onRevise={revise} onCustomer={c => startFor(c)} />}
      {panel?.kind === 'help' && <HelpPanel role={role} email={session.user.email ?? ''} start={panel.q} onClose={() => setPanel(null)} onSignOut={signOut} />}
      {role && <WhatsNew role={role} />}
      <FeedbackButton screen={fbScreen} proposalRef={fbProposal != null ? String(fbProposal) : null} showAuthor={isAdmin} />
    </div>
  );
}
