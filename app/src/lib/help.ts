// In-app Help and What's new (Nathan 2026-12-10, borrowed from Heartwood Stringline).
// Each section or topic can name roles, so people only read about what their login can use.
// Any change people would notice adds an entry at the top of UPDATES, in the same commit.

export type Role = 'admin' | 'manager' | 'office' | 'rep' | 'crew';
export type HelpTopic = { title: string; text: string; roles?: Role[] };
export type HelpSection = { title: string; roles?: Role[]; topics: HelpTopic[]; /** Shown only to logins with the Calls tab. */ calls?: boolean };
export type Update = { id: string; date: string; title: string; text: string; roles?: Role[] };

const OFFICE: Role[] = ['admin', 'manager', 'office'];
const STAFF: Role[] = ['admin', 'manager', 'office', 'rep'];

export const HELP: HelpSection[] = [
  { title: 'Getting started', roles: STAFF, topics: [
    { title: 'The tabs', text: 'Schedule lists your FieldRoutes appointments. Proposal is the proposal you are working on (Customer, Drawing, Inspection, Work, Proposal). Reps also have Open, their saved proposals that are not signed yet. The office has Board, Crews, Sales (with Open proposals inside it) and WDIs, and admins have Margin and Prices. On a phone the tabs are a bar at the bottom of the screen; on a computer they sit under the header.' },
    { title: 'Next and Back', text: 'On each step of a proposal, Next and Back stay at the bottom of the screen, so you never scroll to find them. You can also tap a step at the top to jump to it. You cannot go past the Drawing until every crawl space has its door marked.' },
    { title: 'Starting over', text: '+ New at the top clears the proposal on this device and starts a fresh one. If the current one was not saved to the office, the app asks first.' },
    { title: 'No signal', text: 'The app keeps working with no signal once you have signed in. Prices and your schedule are kept on the device. A signed proposal waits on the phone and sends itself when signal comes back. Searching FieldRoutes needs signal.' },
    { title: 'Search', text: 'Press 🔍 at the top, or Ctrl+K (Cmd+K on a Mac) or the / key on a computer. Type a customer name, address or proposal number to find a saved proposal or WDI, or a word to find a Help topic or a tab. Press Search FieldRoutes to look up a customer and start a proposal for them.' },
    { title: 'This month so far', text: 'The strip at the top of Schedule and Open shows the proposals you wrote this month, how many sold, the dollars sold and your close rate (sold divided by written). Managers and the office also see the team total and each rep.' },
  ]},
  { title: 'My schedule', roles: STAFF, topics: [
    { title: 'What shows', text: 'Your FieldRoutes appointments for the next 7 days, booked on your route under your name. Each shows the time, customer, address and appointment type. It loads when you open the tab; Refresh pulls the latest. The last list loaded stays on your phone, so it still shows in a crawl space.' },
    { title: 'Start a proposal from an appointment', text: 'Tap Start proposal on an appointment. The app starts a new proposal with the customer\'s name, address, phone, email and FieldRoutes number filled in, so the signed copy lands on the right customer in FieldRoutes. If the proposal on your phone was not saved to the office yet, the app asks first.' },
    { title: 'Nothing shows?', text: 'Your login is matched to your FieldRoutes employee by first and last name. If your name is spelled differently in FieldRoutes, ask an admin to fix the match under Who is who on the Schedule tab.' },
    { title: 'Other people\'s schedules', roles: OFFICE, text: 'Pick a person at the top of the Schedule tab to see their appointments and start a proposal for one of them.' },
    { title: 'Who is who', roles: ['admin'], text: 'Who is who on the Schedule tab lists every login with the FieldRoutes employee it is matched to. Type a FieldRoutes employee number to change a match, or clear it to match by name again.' },
    { title: 'Changing an appointment', text: 'The schedule is read only. Book, move or cancel appointments in FieldRoutes as usual; the app shows the change the next time you refresh.' },
  ]},
  { title: 'Building a proposal', roles: STAFF, topics: [
    { title: 'Customer', text: 'Search FieldRoutes by last name, phone or street address and tap the customer, or type a new one. Pick Talent Foundation Solutions or Talent Pest Control for the branding. Last name, address and a phone or email are needed.' },
    { title: 'Drawing', text: 'Draw each crawl space or foundation section. The app works out linear feet of wall and interior square feet, and you can override them. Mark each crawl space door. Tap ✏️ Marks to add damaged lumber (a red dashed line along the bad joist, beam or sill), damage, rot, beams, joists, piers, notes and your own text; the customer sees the drawing on the proposal.' },
    { title: 'Save a draft', text: 'Save draft, at the bottom of every step, keeps the proposal in Open under Drafts so you can finish it later, even with no inspection points or work items yet (for example, draw before the inspection). Nothing goes to the customer, the office or FieldRoutes. Tap Continue in Open to pick it up. The draft goes away once you save or sign the real proposal.' },
    { title: 'Inspection', text: 'Answer the 27-point inspection. Findings suggest work on the Work step. Add a note under each finding marked in orange.' },
    { title: 'Work', text: 'Pick the work and quantities. Suggested items come from the inspection. Prices come from the price book.' },
    { title: 'Proposal and signing', text: 'The customer sees packages with one total, not a price on every line. Pick the payment method and down payment (jobs over $4,000 need at least 25% down). Discounts over 5% flag your manager; 10% or more needs John, Ian or Nathan to approve (military 10% alone does not). Then sign in person on the screen, Email to customer to sign later, or Save, not signed yet to finish later from Open. Save, not signed yet does not email the customer: it numbers the proposal and adds an unsigned copy to FieldRoutes, hidden from the customer portal.' },
    { title: 'The crawl space in 3D', text: 'When the drawing has a crawl space and at least three things marked, and the proposal totals $4,000 or more after any discount, the Proposal step offers a 3D view. Tick Include the 3D view, then Open the 3D view. Today shows what you marked; The plan shows only the work on this proposal, and leaves out any package the customer unchecks. Wall lengths, square feet and every spot come from your drawing, so draw beams and joists where they really go. Tap a beam or joist on the drawing to say replace or add new. On Work, tap Pick the spot under a photo to show it at that spot. If you measured the crawl height, put it in 3D settings; otherwise it shows 42 inches. The customer sees it on the emailed signing link too. It is an illustration, not an engineering plan.' },
    { title: 'When the customer opens it', text: 'When you email a proposal to sign, you get an alert the first time the customer opens it. Automatic checks by email security scanners are not counted. Open shows how many times it was opened.' },
  ]},
  { title: 'Open proposals', roles: STAFF, topics: [
    { title: 'What is listed', text: 'Proposals saved but not signed yet, oldest first. Reps see their own; managers and the office see everyone\'s. Ones open more than 30 days are marked.' },
    { title: 'Signed outside the app', text: 'If the customer signed on paper or in another tool such as Authentisign, tap Signed outside the app, pick the signed PDF, and enter who signed and the date. It marks the proposal signed, adds the PDF to FieldRoutes and emails the rep, Lindsey and John. The customer is not emailed.' },
    { title: 'Duplicate a proposal', text: 'Tap Duplicate on an open proposal or a saved draft to copy all of it: customer, drawing, inspection, work and photos. For a signed or lost one, find it with Search and tap Duplicate there. Good for a partial scope: build the full scope, duplicate it, then take items off. Marks stay on the drawing until you delete them there. Then save, email or sign the copy. It gets its own number and today\'s prices, and the original and its signing link stay as they are. A discount that needs approval has to be approved again. If the copy replaces the original, Void the original so it is not counted twice.' },
    { title: 'Open to sign and Mark lost', text: 'Open to sign loads the proposal on your device so the customer can sign it. Mark lost takes it off the list with a reason. Void is for tests and proposals you are redoing: it comes off the list and out of the numbers, and the customer\'s signing link stops working.' },
  ]},
  { title: 'Calls', roles: ['admin', 'manager', 'rep'], calls: true, topics: [
    { title: 'Your calls for today', text: 'Calls shows about six customers a day. Customers who wrote or called and got no answer come first. Tap Call in Podium: the app copies the number, and you make the call from Podium. Then pick what happened. A voicemail counts.' },
    { title: 'Which calls count', text: 'Only calls made in Podium count, and they show up in about 15 minutes. You can log one call a week from your own cell phone.' },
    { title: 'Set a follow-up date', text: 'If the job doesn\'t close, pick the next date before your next call. A date more than 21 days out needs a reason. John gets an email when a customer goes 22 days without a call, or a day after a follow-up date is missed.' },
    { title: 'Older jobs', text: 'Your own list goes back 60 days. Older proposals are in Older jobs, where any rep can take one. Take it, then call from Podium within 3 days or it goes back. You can hold three you haven\'t called yet. Each card says if Corry called or Talent AI is texting them.' },
    { title: 'When Talent AI is texting a customer', text: 'Read the Podium thread before you call. After the call, send a short text from Podium. That stops Talent AI.' },
    { title: 'Points and cards', text: 'You earn points for real conversations, visits booked and signed jobs, and double for another rep\'s older job. Dialing earns nothing. Finish your list to draw a card, and have two real conversations in a day to draw another. The best poker hand of the month wins.' },
  ]},
  { title: 'WDI inspections', roles: STAFF, topics: [
    { title: 'Doing a WDI', text: 'On the Customer step, turn on WDI inspection and pick pre-listing or buyer side. Fill in the NPMA-33 and Moisture steps, then Report. Sending puts an email draft in office@ for a CSR to send and adds the PDFs to FieldRoutes.' },
    { title: 'Correct and re-issue', roles: OFFICE, text: 'WDIs lists saved WDI reports. Correct and re-issue reopens one, and sending it again marks the PDFs Revised.' },
  ]},
  { title: 'Office', roles: OFFICE, topics: [
    { title: 'Prep steps', text: 'Board > Pipeline shows a Prep line on jobs that need it: permit, beam or pier work, an electrician, jobs over $4,000 and real estate jobs. Tap the job to mark a step Done, take it off with Not needed, or add one. The electrician step fills in by itself once an Electrician Plug In is on the FieldRoutes schedule. A line turns red when the crew starts within 3 days and something is still open. Managers and admins pick who owns each step under Who owns the prep steps.' },
    { title: 'Materials', text: 'Board > Materials lists what scheduled jobs need, by the day each job starts, or added up for the week (Week totals). Tap a job, or any job on the Calendar or Pipeline, to see its own materials. Numbers come from the price book recipes. Vapor barrier, insulation and drain work that FieldRoutes books as quantity 1 shows under Measure first, and items with no recipe show under No materials set up (add them in Prices > Materials).' },
    { title: 'Open proposals', text: 'Office, managers and admins find every open proposal under Sales > Open proposals: the app\'s own first, then SmarterLaunch and ArcSite (copied daily from the office computer, read-only). Reps keep their own Open tab.' },
    { title: 'Prices', roles: ['admin'], text: 'Prices edits the price book, material costs and the educational material attached to proposals. Changes reach phones the next time they sign in with signal.' },
  ]},
  { title: 'Crews and points', roles: ['admin', 'manager', 'office', 'crew'], topics: [
    { title: 'Points, not dollars', text: 'Each job on a crew\'s schedule is worth points, so leads see progress without seeing revenue. 100 points is the crew\'s daily goal: the company\'s monthly goal (2027: same month last year plus 19%) times the crew\'s share, spread over the month\'s workdays. Booked shows everything scheduled; points past 100 are bonus. Multi-day jobs are split across their days. The office tab is called Crews and can show any crew.' },
    { title: 'Checking off a job', text: 'Tap Done when a job is finished, then tap what you did (required). Part done earns half; Couldn\'t needs a reason. Customer, weather and missing-materials jobs come out of the day\'s goal. Forgot to tap? The job still counts once FieldRoutes shows it complete or GPS shows the truck there. You can check off today and the last 3 days.' },
    { title: 'Streaks and callbacks', text: 'A day counts toward the streak when the crew earns 90% of the 100-point goal. A light day (under 100 booked) never breaks the streak; it adds to it only when the lead tapped Ask for more work (which texts the office), the crew finished everything booked including new work, and GPS shows 5+ hours on site. Asking and then not finishing is a miss. Office: asks show at the top of the Crews tab. Days with no crew work, rain days and days a manager excuses don\'t break it. Workmanship callbacks (and Service Quality Assurance reservices the office has not tagged yet) cost 25 points on the day of the callback.' },
  ]},
  { title: 'Help and feedback', topics: [
    { title: 'How-to videos', text: 'Tap Videos at the top of Help for short videos that show how to use the app. Tap one to play it, and tap the full screen button on the player to make it bigger. Videos need signal.' },
    { title: 'Add a how-to video', roles: ['admin'], text: 'Help > Videos > Add a video. Give it a title, pick an MP4 or MOV up to 50 MB (or paste a link), and choose who sees it. Edit changes, hides or removes one, and Move up changes the order. No app update is needed.' },
    { title: 'Leave feedback', text: 'Press Feedback at the bottom right of any screen, type or say what should change, and send. A picture of the screen goes with it. My notes shows what happened to each one.' },
    { title: 'What\'s new', text: 'A list of changes pops up once after each update. See them all under Update history at the bottom of Help.' },
  ]},
];

export const UPDATES: Update[] = [
  { id: '2026-12-29-videos', date: 'Dec 29, 2026', title: 'How-to videos in Help', roles: STAFF,
    text: 'Help now has a Videos section with short videos that show how to use the app. Tap Help at the top, then Videos. More will be added over time.' },
  { id: '2026-12-28-annual-appts', date: 'Dec 28, 2026', title: 'Sales scorecard: annual inspections and quotes by home', roles: OFFICE,
    text: 'On the Sales scorecard, Appts and Booked ahead now include annual inspections, Sentricon annuals too, because reps sell at them. A new Annuals column shows how many. Quoted now counts each home once, even when you send several options; Quoted $ still adds up every option. Close rate has not changed: it is still based on service, foundation and second opinion inspections.' },
  { id: '2026-12-26-new-leads', date: 'Dec 26, 2026', title: 'New leads list', roles: OFFICE,
    text: 'Sales > New leads shows homeowner leads with no visit booked: people waiting on an answer first, then the ones nobody has contacted, longest wait on top. Podium calls and texts, email from office@ and FieldRoutes notes fill in on their own, so there is nothing extra to log. If you used your own phone, tap No answer, Talked or Texted and the next call date sets itself. A lead leaves the list when FieldRoutes has a visit. Managers and admins also get how fast each source is contacted and how many book.' },
  { id: '2026-12-26-barrier-photos', date: 'Dec 26, 2026', title: 'Finished photos match the vapor barrier', roles: STAFF,
    text: 'Photos from past jobs now go with the exact vapor barrier you are selling. A 10 mil taped job no longer offers the encapsulation photo with wrapped piers. To add photos, put them in Teams under 03. Operations > Proposal Photos for Sales App, in the folder for that product. The file name becomes the caption, and new photos reach the app in about 15 minutes.' },
  { id: '2026-12-24-three-d', date: 'Dec 24, 2026', title: 'Show the crawl space in 3D', roles: STAFF,
    text: 'The Proposal step can now show the customer their crawl space in 3D, built from your drawing: what you found today, and the plan with the work on this proposal done. Tick Include the 3D view under the drawing. It also goes on the link when you email the proposal to sign. It is offered when a drawing has a crawl space and at least three things marked, and the proposal totals $4,000 or more. On the Drawing step, tap a beam or joist to say replace or add new. On Work, tie each photo to its spot. Also fixed: when a house and an addition are drawn as one outline, the square feet now count both, and the exterior perimeter leaves out the wall they share.' },
  { id: '2026-12-24-prep', date: 'Dec 24, 2026', title: 'Prep steps on the Board', roles: OFFICE,
    text: 'Board > Pipeline now shows what is left to do before a job starts: deposit, financing, permit, electrician, materials, customer told, and the closing date on real estate jobs. Only jobs that need prep get the steps. Tap a job to mark them. Jobs booked under extra days no longer show as needing a date, and a line tells you when a job needs fixing in FieldRoutes.' },
  { id: '2026-12-24-nightly-causes', date: 'Dec 24, 2026', title: 'Callback causes suggested every night', roles: OFFICE,
    text: 'Each morning, the Service tab has a suggested cause for new callbacks, read from the FieldRoutes notes and CompanyCam photos. Tap Accept or pick a different cause. Nothing is confirmed until someone does. What keeps coming back shows the same repair on two or more callbacks and which crew did the original job.' },
  { id: '2026-12-24-duplicate', date: 'Dec 24, 2026', title: 'Duplicate a proposal', roles: STAFF,
    text: 'Open proposals and saved drafts have a new Duplicate button. It copies the customer, drawing, inspection, work and photos into a new proposal so you can change something, such as taking items off for a partial scope, without touching the original. Signed and lost proposals can be duplicated from Search. If the copy replaces the original, Void the original.' },
  { id: '2026-12-23-taped', date: 'Dec 23, 2026', title: 'Homeowners: taped vapor barrier only', roles: STAFF,
    text: 'Homeowner proposals now offer vapor barrier with taped seams only. The staked one is for WDIs and real estate repairs: tick "Real estate repairs" under Down payment on the Work step and it shows up. If an open proposal has the staked one, tap Change to taped seams on that line before you send it.' },
  { id: '2026-12-23-outside', date: 'Dec 23, 2026', title: 'Signed outside the app', roles: STAFF,
    text: 'Open proposals have a new Signed outside the app button for copies signed on paper or in a tool like Authentisign: add the signed PDF and it is marked signed, filed in FieldRoutes and emailed to the rep, Lindsey and John. New proposal PDFs end with lines to sign and date on instead of a red Not signed. Automatic opens by email security scanners no longer set off the opened alert.' },
  { id: '2026-12-23-discount', date: 'Dec 23, 2026', title: 'Discounts over 10%', roles: STAFF,
    text: 'You can now go over 10%, for example an incentive on top of a military discount. Type the combined percent on the Work step and pick who approved it (John, Ian or Nathan). Get their OK first. Military 10% on its own still needs no approval.' },
  { id: '2026-12-21-drawing4', date: 'Dec 21, 2026', title: 'Number keys, lock, hold menu, fill joists', roles: STAFF,
    text: 'Drawing: tap a wall for big number keys (feet, then "in" for inches). A typed length is locked 🔒, so moving corners in Edit shape keeps it; tap the lock to free it. Touch and hold a wall or a mark for its menu (type length, lock, duplicate, repeat, delete). A fast pinch in shows the whole drawing. On a sideways iPad the products sit in a column beside the drawing. Select a beam and tap 12, 16 or 24 in to fill joists across to the next beam.' },
  { id: '2026-12-21-drawing3', date: 'Dec 21, 2026', title: 'Magnifier, show / hide, bigger handles', roles: STAFF,
    text: 'Drawing: while you drag with a finger or pencil, a magnifier above your finger shows exactly where the wall end, corner or mark will land. New Show switches (Lengths, Marks, Text, Other sections) hide things only while you draw; the proposal still shows everything. Dots, corners and line ends are easier to grab, and rows of joists show one J and small dots instead of a pile of labels.' },
  { id: '2026-12-21-drawing2', date: 'Dec 21, 2026', title: 'Box tool, Repeat, Redo', roles: STAFF,
    text: 'Drawing: ▭ Box draws a whole rectangle in one drag, corner to corner. Select a joist, beam or pier and tap Repeat for more of them at 16 in, 24 in, 8 ft or any spacing. Redo sits next to Undo; a two-finger tap undoes and a three-finger tap redoes. Wall lengths no longer sit on top of each other.' },
  { id: '2026-12-21-drawing', date: 'Dec 21, 2026', title: 'Detached garages and sheds, easier beams and joists', roles: STAFF,
    text: 'Drawing: new + Detached garage / shed button. The building sits beside the house, never snaps onto it, is not crawl space, and its outside walls count toward the exterior perimeter for termite treatment (uncheck Exterior perimeter if you are not treating it). Marks: the product you pick keeps adding until you tap it again or tap Select / move; with nothing picked, taps only select and one finger slides the drawing. Beams and joists go only straight across or up and down. Tap a beam or joist to select it, drag it to move it, and tap Duplicate for a copy right beside it.' },
  { id: '2026-12-21-companycam-drawing', date: 'Dec 21, 2026', title: 'Drawings go to CompanyCam', roles: STAFF,
    text: 'When a proposal is signed, the drawing (lengths, marks and notes) is added as a photo tagged Drawing on that home\'s CompanyCam job, so the crew has it. If there is no CompanyCam job yet, it is added as soon as one is made. You can also tap 📷 Send drawing to CompanyCam at the bottom of the Drawing step at any time. Draw on it or add notes in CompanyCam.' },
  { id: '2026-12-14-void', date: 'Dec 14, 2026', title: 'Void a proposal', roles: STAFF,
    text: 'Open proposals now have a Void button for tests and proposals you are redoing. A voided proposal comes off the list and out of the numbers, and its signing link stops working.' },
  { id: '2026-12-14-tabs2', date: 'Dec 14, 2026', title: 'Materials on the Board', roles: ['admin', 'manager', 'office'],
    text: 'New Board > Materials: what scheduled jobs need, by day or added up for the week, with a crew filter. Tapping a job on the Calendar or Pipeline now shows its materials too. Work FieldRoutes has no size for is listed under Measure first.' },
  { id: '2026-12-14-tabs1', date: 'Dec 14, 2026', title: 'Fewer tabs', roles: ['admin', 'manager', 'office'],
    text: 'Jobs and Close out are gone: sold jobs are on the Board, and close-out happens in FieldRoutes. Open proposals moved under Sales (Sales > Open proposals), including SmarterLaunch and ArcSite ones. Reps still have their own Open tab.' },
  { id: '2026-12-14-drafts', date: 'Dec 14, 2026', title: 'Save draft and damaged lumber', roles: STAFF,
    text: 'New Save draft button at the bottom of every proposal step: keep a proposal at any point (drawing done, no inspection yet) and finish it later from Open > Drafts. Nothing is sent to the customer. On the Drawing, tap ✏️ Marks for damaged lumber (a red dashed line along the bad joist, beam or sill), damage, rot, joists, beams, notes and text.' },
  { id: '2026-12-14-crew', date: 'Dec 14, 2026', title: 'Crew points and streaks', roles: ['admin', 'manager', 'office', 'crew'],
    text: 'New crew screen: booked vs done as points toward the day\'s goal (100 points = the crew\'s daily goal, no dollars), the next two weeks, a streak of days at goal, callbacks and what they cost, a weekly leaderboard and badges. Crew leads tap Done on each job; FieldRoutes and GPS fill in if they forget.' },
  { id: '2026-12-13-sales', date: 'Dec 13, 2026', title: 'Sales rep scorecard', roles: ['admin', 'manager', 'office'],
    text: 'New Sales tab: one row per rep with inspections, sit-downs, won, close rate, days to win, sold $, average sale, cancellations and appointments booked ahead, for month to date, last month, 90 days, year to date or 12 months. Tap a rep to see what they sold and who they inspected that has not signed. Sold by month shows each rep\'s sold $ by month. Numbers come from FieldRoutes overnight.' },
  { id: '2026-12-11', date: 'Dec 11, 2026', title: 'Job board', roles: ['admin', 'manager', 'office'],
    text: 'Jobs now opens on a Board: every sold job sits in a stage (Sold, Ready to schedule, Scheduled, In progress, Closed out, Costed). Tap Materials on a job to see what to order for it. Tick financing, deposit and permit as they happen; the job moves to Ready by itself, then add the scheduled date. Jobs sitting too long in a stage turn orange. The crew close-out moves a job to Closed out.' },
  { id: '2026-12-10', date: 'Dec 10, 2026', title: 'Schedule, search, Help and a new layout',
    text: 'New Schedule tab with your FieldRoutes appointments: tap one to start a proposal for that customer. Tabs are now a bar at the bottom of a phone, and Next and Back stay at the bottom of each step. New 🔍 Search finds saved proposals, WDIs and FieldRoutes customers. New ? Help explains every screen, and This month so far shows your proposals, sales and close rate.' },
];

const can = (roles: Role[] | undefined, role: string) => !roles || roles.includes(role as Role);

/** Help for this role, filtered by the search words (every word must appear in the topic title or text). */
export function helpFor(role: string, q = '', calls = false): HelpSection[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return HELP.filter(s => can(s.roles, role) && (calls || !s.calls)).map(s => ({
    ...s,
    topics: s.topics.filter(t => can(t.roles, role) && words.every(w => `${s.title} ${t.title} ${t.text}`.toLowerCase().includes(w))),
  })).filter(s => s.topics.length > 0);
}

export const updatesFor = (role: string) => UPDATES.filter(u => can(u.roles, role));

const SEEN = 'talent_whats_new_seen';
/** Updates this role has not seen on this device, newest first. */
export function unseenUpdates(role: string, seen = localStorage.getItem(SEEN)) {
  return updatesFor(role).filter(u => !seen || u.id > seen);
}
export const markUpdatesSeen = () => { if (UPDATES[0]) localStorage.setItem(SEEN, UPDATES[0].id); };
