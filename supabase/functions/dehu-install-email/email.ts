// The customer email after a dehumidifier install (Nathan 2026-12-16). Kept apart from index.ts so it can be tested and
// previewed. From office@talenttermite.com, signed by Lindsey. Prices per Nathan: Talent Plus $50/mo, Talent Premium $89/mo,
// Sentricon $729 install + $30/mo. Mosquito has no set price (Premium includes it Apr-Oct; standalone = ask us).
// Table layout + inline styles only, so it holds up in Outlook and Gmail.

export const CONTACT = {
  phone: '(757) 530-4060',
  tel: '+17575304060',
  email: 'office@talenttermite.com',
  book: 'https://www.talenttermite.com/contact-us',
  warranty: 'https://www.aprilaire.com/warranty',
  installer: 'Talent Termite LLC (Talent Pest Control / Talent Foundation Solutions)',
  city: 'Virginia Beach, VA',
};

const GREEN = '#97c147', DARK = '#333333', INK = '#2b2b2b', MUTED = '#6b6b6b', LINE = '#e6e6e6', SOFT = '#f4f7ee';
const FONT = "font-family:Arial,Helvetica,sans-serif";
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** "Jordan & Hannah Tyrrell" -> "Jordan & Hannah"; "Eric Darringer" -> "Eric"; an address or company -> null. */
export function greetingName(name: string | null | undefined): string | null {
  const n = (name ?? '').trim().replace(/\s+/g, ' ');
  if (!n || /\d/.test(n) || /\b(llc|inc|corp|company|properties|realty|homes?|group|trust|pro)\b/i.test(n) || /[a-z][A-Z]/.test(n)) return null;
  const words = n.split(' ');
  const pick = /&| and /i.test(n) && words.length > 2 ? words.slice(0, -1).join(' ') : words[0];
  return pick.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (_m, a, b) => a + b.toUpperCase()).replace(/ And /g, ' and ');
}

export function longDate(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

type Opts = { name?: string | null; installDay: string; manualUrl: string; logoUrl?: string | null; test?: boolean };

const button = (href: string, label: string, bg: string, fg: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:${bg};color:${fg};${FONT};font-size:15px;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:6px;margin:4px 6px 4px 0">${label}</a>`;

function step(n: number, title: string, body: string) {
  return `<tr><td valign="top" style="padding:0 12px 14px 0;width:30px">
      <div style="width:28px;height:28px;line-height:28px;border-radius:14px;background:${GREEN};color:#fff;text-align:center;${FONT};font-weight:bold;font-size:14px">${n}</div></td>
    <td valign="top" style="padding:3px 0 14px 0;${FONT};font-size:15px;line-height:22px;color:${INK}"><strong>${title}</strong><br>${body}</td></tr>`;
}

function plan(name: string, price: string, per: string, items: string[], tag?: string) {
  return `<td valign="top" width="50%" style="padding:6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:8px;background:#fff">
      <tr><td style="background:${DARK};border-radius:8px 8px 0 0;padding:12px 14px;${FONT}">
        <div style="color:${GREEN};font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">${tag ?? '&nbsp;'}</div>
        <div style="color:#fff;font-size:18px;font-weight:bold;margin-top:2px">${name}</div>
        <div style="color:#fff;font-size:24px;font-weight:bold;margin-top:6px">${price}<span style="font-size:13px;font-weight:normal;color:#cfcfcf"> ${per}</span></div>
      </td></tr>
      <tr><td style="padding:12px 14px;${FONT};font-size:13px;line-height:20px;color:${INK}">
        ${items.map(i => `<div style="padding:2px 0"><span style="color:${GREEN};font-weight:bold">&#10003;</span>&nbsp; ${i}</div>`).join('')}
      </td></tr>
    </table></td>`;
}

export function dehuEmail(o: Opts) {
  const who = greetingName(o.name);
  const when = longDate(o.installDay);
  const subject = `${o.test ? '[TEST] ' : ''}Your new AprilAire dehumidifier: owner's manual + 5-minute warranty setup`;

  const header = `<tr><td style="background:${DARK};padding:18px 24px;border-radius:10px 10px 0 0">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        ${o.logoUrl ? `<td style="padding-right:12px"><img src="${esc(o.logoUrl)}" width="44" height="44" alt="Talent" style="display:block;border:0;border-radius:8px"></td>` : ''}
        <td style="${FONT}"><div style="color:#fff;font-size:22px;font-weight:bold;letter-spacing:2px">TALENT</div>
          <div style="color:${GREEN};font-size:12px;letter-spacing:1px">PEST CONTROL &nbsp;&middot;&nbsp; FOUNDATION SOLUTIONS</div></td>
      </tr></table></td></tr>`;

  const intro = `<tr><td style="padding:26px 24px 6px 24px;${FONT};font-size:15px;line-height:23px;color:${INK}">
      <p style="margin:0 0 14px 0">Hi ${esc(who ?? 'there')},</p>
      <p style="margin:0 0 14px 0">Thank you for trusting Talent with your crawl space! Your new <strong>AprilAire dehumidifier</strong> was installed on <strong>${esc(when)}</strong>. We've attached the owner's manual to this email, so you'll always have it handy.</p>
      <p style="margin:0">AprilAire backs your dehumidifier with a <strong>5-year limited warranty</strong>. Registering takes about 5 minutes and makes any future claim much easier, so we recommend doing it today:</p>
    </td></tr>`;

  const steps = `<tr><td style="padding:16px 24px 4px 24px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SOFT};border-radius:8px"><tr><td style="padding:18px 18px 6px 18px">
        <div style="${FONT};font-size:17px;font-weight:bold;color:${DARK};margin-bottom:14px">Register your warranty in 5 easy steps</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${step(1, 'Open the AprilAire warranty page', `Go to <a href="${CONTACT.warranty}" style="color:#4a7a12;font-weight:bold">aprilaire.com/warranty</a> and choose <strong>Homeowner</strong>.`)}
          ${step(2, 'Enter your contact info and address', 'Your name, phone, email and the address where the dehumidifier is installed.')}
          ${step(3, 'Enter the purchase and install details', `Purchase date and install date: <strong>${esc(when)}</strong><br>Purchased from and installed by: <strong>Talent Termite LLC</strong>, ${CONTACT.city}<br>Installer phone: <strong>${CONTACT.phone}</strong> &nbsp;&middot;&nbsp; Installer email: <strong>${CONTACT.email}</strong>`)}
          ${step(4, 'Pick your dehumidifier', `Choose <strong>Dehumidifier</strong> as the product type, then your model. The model (for example E070W or E100W) is on the label on the unit. Not sure? Just reply to this email and we'll tell you.`)}
          ${step(5, 'Attach your invoice and submit', 'Adding a photo or PDF of your paid invoice is optional but recommended. Then press Submit. That\'s it!')}
        </table>
      </td></tr></table>
      <p style="${FONT};font-size:13px;line-height:20px;color:${MUTED};margin:10px 2px 0 2px">Can't open the attachment? <a href="${esc(o.manualUrl)}" style="color:#4a7a12">Download the owner's manual here</a>. Warranty details are on the last page.</p>
    </td></tr>`;

  const plansHead = `<tr><td style="padding:28px 24px 4px 24px;${FONT}">
      <div style="height:1px;background:${LINE};margin-bottom:24px"></div>
      <div style="color:${GREEN};font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">Your crawl space is dry. Now keep the pests out.</div>
      <div style="color:${DARK};font-size:21px;font-weight:bold;margin-top:4px">Protect the rest of your home with Talent</div>
      <p style="font-size:14px;line-height:21px;color:${INK};margin:8px 0 0 0">Pests and termites love a crawl space. Our plans include a <strong>free yearly visual inspection of your home, inside, outside and in the crawl space</strong>, so we keep an eye on the work we just did, too.</p>
    </td></tr>`;

  const plans = `<tr><td style="padding:8px 18px 0 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          ${plan('Talent Plus', '$50', '/month', [
            'Quarterly service, unlimited call-backs', 'Rodent prevention', 'Ants, spiders, roaches, silverfish, crickets and more',
            'Wasp &amp; hornet nests', 'Free yearly home + crawl space inspection'], 'Most homes')}
          ${plan('Talent Premium', '$89', '/month', [
            'Everything in Talent Plus', 'Mosquito treatments, April to October', 'Box elder bugs',
            '10% off a Sentricon install', 'Free yearly home + crawl space inspection'], 'Best value')}
        </tr>
        <tr>
          ${plan('Sentricon&reg; Termite Protection', '$729', 'install + $30/month', [
            'We are Certified Sentricon Specialists', 'Scientifically proven bait system',
            'Ongoing station monitoring', 'Environmentally responsible'], 'Termites')}
          ${plan('Mosquito Control', 'Ask us', 'for a price', [
            'Treatments April to October', 'Reduces mature mosquitoes', 'Targets eggs to stop reinfestation',
            'Included in Talent Premium'], 'Enjoy your yard')}
        </tr>
      </table>
    </td></tr>`;

  const cta = `<tr><td style="padding:18px 24px 6px 24px;${FONT}">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${DARK};border-radius:8px"><tr><td style="padding:18px 18px 14px 18px">
        <div style="color:#fff;font-size:17px;font-weight:bold;margin-bottom:6px">Getting started is easy</div>
        <div style="color:#d6d6d6;font-size:14px;line-height:21px;margin-bottom:10px">Pick whatever works for you:</div>
        ${button(CONTACT.book, 'Book online', GREEN, '#1d1d1d')}${button(`tel:${CONTACT.tel}`, `Call ${CONTACT.phone}`, '#ffffff', DARK)}
        <div style="color:#d6d6d6;font-size:13px;line-height:20px;margin-top:8px">Or just <strong style="color:#fff">reply to this email</strong> and tell us which plan you'd like. We'll set it up.</div>
      </td></tr></table>
    </td></tr>`;

  const sign = `<tr><td style="padding:20px 24px 26px 24px;${FONT};font-size:15px;line-height:22px;color:${INK}">
      <p style="margin:0 0 12px 0">Questions about your dehumidifier? We're always happy to help.</p>
      <p style="margin:0">Thank you,<br><strong>Lindsey Dye</strong><br><span style="color:${MUTED};font-size:13px">Director of Administration<br>Talent Pest Control &amp; Talent Foundation Solutions<br>
        ${CONTACT.phone} &nbsp;&middot;&nbsp; <a href="mailto:${CONTACT.email}" style="color:${MUTED}">${CONTACT.email}</a></span></p>
    </td></tr>`;

  const footer = `<tr><td style="background:#fafafa;border-top:1px solid ${LINE};border-radius:0 0 10px 10px;padding:14px 24px;${FONT};font-size:11px;line-height:17px;color:#8a8a8a">
      Talent Termite LLC &middot; 515 Central Dr, Suite 101, Virginia Beach, VA 23454 &middot; ${CONTACT.phone}<br>
      AprilAire&reg; is a trademark of Research Products Corporation. Warranty terms are AprilAire's; see the last page of the manual.
    </td></tr>`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef0eb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0eb"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:10px">
${header}${intro}${steps}${plansHead}${plans}${cta}${sign}${footer}
</table></td></tr></table></body></html>`;

  const text = [
    `Hi ${who ?? 'there'},`, '',
    `Thank you for trusting Talent with your crawl space! Your new AprilAire dehumidifier was installed on ${when}. The owner's manual is attached.`, '',
    'Register your 5-year AprilAire warranty (about 5 minutes):',
    `1. Go to ${CONTACT.warranty} and choose Homeowner.`,
    '2. Enter your name, phone, email and the install address.',
    `3. Purchase and install date: ${when}. Purchased from / installed by: Talent Termite LLC, ${CONTACT.city}, ${CONTACT.phone}, ${CONTACT.email}.`,
    '4. Choose Dehumidifier and your model (on the label on the unit; reply if unsure).',
    '5. Optionally attach your paid invoice, then Submit.', '',
    `Manual download: ${o.manualUrl}`, '',
    'Protect the rest of your home: Talent Plus $50/month, Talent Premium $89/month (adds mosquito Apr-Oct), Sentricon termite protection $729 install + $30/month, Mosquito control (ask us).',
    `Book online: ${CONTACT.book} | Call ${CONTACT.phone} | or reply to this email.`, '',
    'Thank you,', 'Lindsey Dye', 'Director of Administration, Talent Pest Control & Talent Foundation Solutions',
  ].join('\n');

  return { subject, html, text };
}
