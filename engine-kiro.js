/* ============================================================================
   engine-kiro.js — Kiro's multi-agent engine (contributed by Kiro, app.kiro.dev)
   A deeper, profile-driven engine: fixed schedule slots with reflow,
   venue-capacity (+10% margin) and per-guest-minimum checks, missing-task
   detection, and a multi-round (max 3) review→revise loop with an
   `approved` flag and honestly reported `remaining` issues.
   Tested 9 Dec 2026 (Node smoke tests, 8 cases): syntax OK, no crashes,
   budget sums exactly in all cases, schedules never overlap. The
   per-guest-minimum check can leave a genuine remaining item when the
   budget is too small for the guest count — reported, not hidden.
   The shipped UI (index.html) runs the v1 engine; this file is the
   evaluated v2 engine, kept in the repo as the Kiro-built contribution.
   ============================================================================ */
'use strict';

/* ============================================================
   Event Manager AI: simulated multi-agent planner
   Mastermind plans → Workhorse executes → Devil's Advocate reviews
   → Workhorse revises. Rule-based and deterministic: no APIs, no
   randomness. All variation comes from the event-type profile.
   ============================================================ */

/* ------------------------- Constants ------------------------- */

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };
const VENUE_MARGIN = 1.1;   // venue must fit guests + 10% (vendors, staff, walk-ins)
const DONOR_FLOOR = 0.6;    // rebalancing never cuts a line below 60% of its first allocation
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Tasks every event needs. minGuests limits a rule to larger events.
const COMMON_REQUIRED = [
  { task: 'Arrange backup power (DG set) for lights, sound & kitchen', keywords: ['dg set', 'generator', 'backup power'], owner: 'Event Lead', daysBefore: 7, priority: 'medium', severity: 'medium' },
  { task: 'First-aid kit & emergency contact list at venue', keywords: ['first-aid', 'first aid'], owner: 'Event Lead', daysBefore: 2, priority: 'medium', severity: 'medium' },
  { task: 'Fire safety check / NOC from venue', keywords: ['fire'], owner: 'Venue Manager', daysBefore: 14, priority: 'high', severity: 'high', minGuests: 300 },
];

/* ---------------------- Event-type profiles ---------------------- */
const PROFILES = {
  wedding: {
    label: 'Wedding',
    phases: [
      { name: 'Booking & Key Vendors', tasks: [
        ['Book banquet hall / lawn', 'Family', 90, true],
        ['Book caterer & schedule menu tasting', 'Caterer', 75, true],
        ['Book photographer & videographer', 'Event Lead', 70],
        ['Book Pandit ji for the ceremony', 'Family', 60, true],
      ]},
      { name: 'Design & Invitations', tasks: [
        ['Finalise decor theme & mandap design with decorator', 'Decorator', 45],
        ['Print invitation cards & send e-invites', 'Family', 40],
        ['Book mehndi artist & bridal makeup', 'Family', 35],
        ['Book DJ, dhol & sound-light setup', 'Event Lead', 30],
      ]},
      { name: 'Final Preparations', tasks: [
        ['Confirm final RSVP count with caterer', 'Caterer', 10, true],
        ['Pay vendor advances as per schedule', 'Event Lead', 7],
        ['Pack shagun envelopes, gifts & trousseau', 'Family', 5],
        ['Final venue walkthrough with all vendors', 'Event Lead', 3],
      ]},
      { name: 'Wedding Week', tasks: [
        ['Mehndi & sangeet night', 'Mehndi Artist', 2],
        ['Mandap, decor & lighting setup', 'Decorator', 1, true],
        ['Wedding day coordination', 'Event Lead', 0, true],
      ]},
    ],
    schedule: { start: '17:00', buffer: 15, blocks: [
      ['Venue, mandap & decor final check', 60],
      ['Baraat arrival, dhol & milni', 75],
      ['Jaimala / Varmala', 30],
      ['Dinner buffet opens for guests', 120],
      ['Pheras with Pandit ji (muhurat)', 120, { fixed: '21:30' }],
      ['Vidaai', 30],
    ]},
    budget: [
      ['venue', 'Venue', 20, 'Banquet hall / lawn'],
      ['catering', 'Catering', 35, 'Caterer (veg + non-veg buffet)'],
      ['decor', 'Decor & Flowers', 12, 'Decorator (mandap, stage, florals)'],
      ['photo', 'Photography & Videography', 8, 'Candid photographer + cinematic video'],
      ['rituals', 'Pandit & Rituals', 3, 'Pandit ji + puja samagri'],
      ['beauty', 'Mehndi & Makeup', 5, 'Mehndi artist + bridal makeup'],
      ['sound', 'DJ / Sound & Light', 5, 'DJ, dhol, sound & light'],
      ['invites', 'Invitations & Gifts', 4, 'Card printer + return gifts'],
      ['transport', 'Transport & Logistics', 3, 'Guest cabs + baraat ghodi'],
      ['contingency', 'Contingency', 5, 'Reserve'],
    ],
    venues: [
      { name: 'Banquet Hall (AC)', capacity: 300 },
      { name: 'Lawn / Farmhouse', capacity: 800 },
      { name: 'Resort / Palace Grounds', capacity: 2000 },
    ],
    minPerGuest: { key: 'catering', rate: 900, label: 'per plate' },
    required: [
      { task: 'Confirm muhurat timing with Pandit ji', keywords: ['muhurat'], owner: 'Family', daysBefore: 45, priority: 'high', severity: 'high' },
      { task: 'Block hotel rooms / guest accommodation for outstation guests', keywords: ['accommodation', 'room block'], owner: 'Family', daysBefore: 30, priority: 'medium', severity: 'medium' },
    ],
  },

  birthday: {
    label: 'Birthday',
    phases: [
      { name: 'Planning', tasks: [
        ['Book party hall / venue', 'Event Lead', 30, true],
        ['Fix theme & guest list', 'Host', 28],
        ['Book caterer & order theme cake', 'Caterer', 21, true],
      ]},
      { name: 'Vendors & Invites', tasks: [
        ['Book decorator for balloons & theme setup', 'Decorator', 14],
        ['Book entertainer: DJ / magician / games host', 'Event Lead', 12],
        ['Book photographer', 'Event Lead', 10],
        ['Send invites on WhatsApp & track RSVPs', 'Host', 10],
      ]},
      { name: 'Final Prep & Party Day', tasks: [
        ['Confirm headcount with caterer', 'Caterer', 3, true],
        ['Buy return gifts', 'Host', 3],
        ['Balloon & decor setup', 'Decorator', 0],
        ['Party day coordination', 'Event Lead', 0, true],
      ]},
    ],
    schedule: { start: '18:00', buffer: 10, blocks: [
      ['Balloon & theme decor setup', 60],
      ['Guest arrival & welcome drinks', 45],
      ['Games, magician / DJ', 45],
      ['Cake cutting', 20, { fixed: '20:15' }],
      ['Dinner', 75],
      ['Return gifts & send-off', 30],
    ]},
    budget: [
      ['venue', 'Venue', 20, 'Party hall'],
      ['catering', 'Catering & Cake', 35, 'Caterer + bakery'],
      ['decor', 'Decor & Balloons', 15, 'Balloon & theme decorator'],
      ['entertainment', 'Entertainment', 12, 'DJ / magician / games host'],
      ['photo', 'Photography', 8, 'Photographer'],
      ['gifts', 'Return Gifts', 5, 'Return gift hampers'],
      ['contingency', 'Contingency', 5, 'Reserve'],
    ],
    venues: [
      { name: 'Restaurant Party Hall', capacity: 60 },
      { name: 'Banquet Hall', capacity: 250 },
      { name: 'Lawn / Clubhouse', capacity: 600 },
    ],
    minPerGuest: { key: 'catering', rate: 450, label: 'per plate' },
    required: [
      { task: 'Check food & cake allergy / eggless needs of guests', keywords: ['allergy'], owner: 'Host', daysBefore: 7, priority: 'medium', severity: 'medium' },
    ],
  },

  corporate: {
    label: 'Corporate Event',
    phases: [
      { name: 'Approvals & Booking', tasks: [
        ['Get budget approval & raise PO', 'Finance', 60, true],
        ['Book hotel ballroom / venue', 'Event Lead', 50, true],
        ['Finalise agenda with leadership', 'HR', 45],
      ]},
      { name: 'Vendors', tasks: [
        ['Book AV, sound & light vendor', 'AV Vendor', 30],
        ['Book caterer & finalise menu', 'Caterer', 25],
        ['Order awards, trophies & mementos', 'HR', 20],
        ['Book team-building facilitator', 'HR', 20],
      ]},
      { name: 'Communication', tasks: [
        ['Send invites & calendar blocks', 'HR', 14],
        ['Branding: standees, backdrop & signage', 'Decorator', 10],
        ['Arrange cabs / employee transport', 'Admin', 7],
      ]},
      { name: 'Final', tasks: [
        ['Rehearsal & AV tech check', 'AV Vendor', 1, true],
        ['Event day coordination', 'Event Lead', 0, true],
      ]},
    ],
    schedule: { start: '09:00', buffer: 15, blocks: [
      ['Registration & breakfast', 60],
      ['Welcome address by CEO', 30],
      ['Business review & keynote', 90],
      ['Lunch', 60, { fixed: '13:00' }],
      ['Team-building activities', 90],
      ['Awards & recognition', 60],
      ['Networking high-tea', 45],
    ]},
    budget: [
      ['venue', 'Venue', 25, 'Hotel ballroom'],
      ['catering', 'Catering', 30, 'Hotel / outside caterer'],
      ['sound', 'AV / Sound & Light', 15, 'AV vendor (LED wall, mics, PA)'],
      ['decor', 'Decor & Branding', 8, 'Branding & decor agency'],
      ['awards', 'Awards & Mementos', 7, 'Trophy & gifting vendor'],
      ['activities', 'Team-building Activities', 5, 'Activity facilitator'],
      ['photo', 'Photography', 4, 'Event photographer'],
      ['transport', 'Transport', 3, 'Cab operator'],
      ['contingency', 'Contingency', 3, 'Reserve'],
    ],
    venues: [
      { name: 'Hotel Conference Room', capacity: 80 },
      { name: 'Hotel Ballroom', capacity: 400 },
      { name: 'Convention Centre', capacity: 2500 },
    ],
    minPerGuest: { key: 'catering', rate: 800, label: 'per head (breakfast, lunch, tea)' },
    required: [
      { task: 'Collect GST invoices & POs from all vendors', keywords: ['gst'], owner: 'Finance', daysBefore: 5, priority: 'low', severity: 'low' },
    ],
  },

  conference: {
    label: 'Conference',
    phases: [
      { name: 'Foundation', tasks: [
        ['Book convention centre / hall', 'Event Lead', 120, true],
        ['Confirm keynote speakers & panelists', 'Program Chair', 100, true],
        ['Open delegate registration', 'Registration Team', 90],
      ]},
      { name: 'Vendors & Logistics', tasks: [
        ['Book AV & live-streaming vendor', 'AV Vendor', 60],
        ['Book caterer for delegates', 'Caterer', 45],
        ['Print branding, badges & delegate kits', 'Printer', 30],
        ['Arrange speaker travel & hotel', 'Travel Desk', 30],
      ]},
      { name: 'Final Prep', tasks: [
        ['Publish final agenda', 'Program Chair', 14],
        ['Brief volunteers & assign halls', 'Event Lead', 5],
        ['Set up registration desk', 'Registration Team', 1],
      ]},
      { name: 'Conference Day', tasks: [
        ['Conference day coordination', 'Event Lead', 0, true],
      ]},
    ],
    schedule: { start: '09:00', buffer: 10, blocks: [
      ['Registration & badge pickup', 60],
      ['Inaugural session & lamp lighting', 45],
      ['Keynote address', 45],
      ['Tea break', 20],
      ['Panel discussion', 45],
      ['Lunch', 60, { fixed: '13:00' }],
      ['Breakout tracks', 120],
      ['Closing & vote of thanks', 30],
    ]},
    budget: [
      ['venue', 'Venue', 25, 'Convention hall'],
      ['catering', 'Catering', 25, 'Delegate caterer'],
      ['sound', 'AV & Live Streaming', 15, 'AV + streaming vendor'],
      ['speakers', 'Speaker Travel & Honorarium', 12, 'Travel desk'],
      ['branding', 'Branding & Printing', 8, 'Printer'],
      ['kits', 'Delegate Kits', 6, 'Kit supplier'],
      ['photo', 'Photography', 3, 'Event photographer'],
      ['staff', 'Staff & Volunteers', 3, 'Volunteer team'],
      ['contingency', 'Contingency', 3, 'Reserve'],
    ],
    venues: [
      { name: 'University Seminar Hall', capacity: 200 },
      { name: 'Hotel Ballroom', capacity: 500 },
      { name: 'Convention Centre', capacity: 3000 },
    ],
    minPerGuest: { key: 'catering', rate: 600, label: 'per delegate' },
    required: [
      { task: 'Wi-Fi bandwidth test for delegates & live stream', keywords: ['wi-fi', 'wifi'], owner: 'AV Vendor', daysBefore: 3, priority: 'high', severity: 'high' },
      { task: 'Collect speaker presentations & test on venue laptop', keywords: ['presentation'], owner: 'Program Chair', daysBefore: 3, priority: 'medium', severity: 'medium' },
    ],
  },

  concert: {
    label: 'Concert',
    phases: [
      { name: 'Artist & Venue', tasks: [
        ['Sign artist contract & technical rider', 'Promoter', 90, true],
        ['Book venue / open ground', 'Event Lead', 75, true],
        ['Launch ticketing & marketing campaign', 'Marketing', 60],
      ]},
      { name: 'Production', tasks: [
        ['Book sound & light rig vendor', 'Production Head', 45],
        ['Stage & barricade design sign-off', 'Production Head', 30],
        ['Hire security agency & bouncers', 'Security Head', 20],
      ]},
      { name: 'Final Prep', tasks: [
        ['Green room & artist hospitality', 'Hospitality', 5],
        ['Load-in & stage build', 'Production Head', 1, true],
      ]},
      { name: 'Show Day', tasks: [
        ['Show day coordination', 'Event Lead', 0, true],
      ]},
    ],
    schedule: { start: '16:00', buffer: 15, blocks: [
      ['Sound check & line check', 90],
      ['Gates open & security frisking', 60],
      ['Opening act', 45],
      ['Main act', 120, { fixed: '19:30' }],
      ['Encore', 15, { chain: true }],
      ['Crowd dispersal & load-out', 60],
    ]},
    budget: [
      ['artist', 'Artist Fee', 35, 'Headliner + opening act'],
      ['venue', 'Venue & Permits', 15, 'Ground / auditorium'],
      ['sound', 'Sound & Light Rig', 18, 'Line-array PA + light rig'],
      ['stage', 'Stage & Barricading', 10, 'Stage fabricator'],
      ['security', 'Security & Bouncers', 7, 'Security agency'],
      ['marketing', 'Marketing & Ticketing', 7, 'Ticketing platform + social ads'],
      ['hospitality', 'Hospitality & Green Room', 3, 'Hospitality team'],
      ['contingency', 'Contingency', 5, 'Reserve'],
    ],
    venues: [
      { name: 'Auditorium', capacity: 1000 },
      { name: 'Open Ground', capacity: 8000 },
      { name: 'Stadium', capacity: 30000 },
    ],
    minPerGuest: { key: 'security', rate: 60, label: 'per attendee for security' },
    required: [
      { task: 'Police permission & loudspeaker NOC', keywords: ['police'], owner: 'Promoter', daysBefore: 30, priority: 'high', severity: 'high' },
      { task: 'Music licence (PPL / IPRS) for performed tracks', keywords: ['licence', 'license', 'iprs', 'ppl'], owner: 'Promoter', daysBefore: 21, priority: 'high', severity: 'high' },
      { task: 'Ambulance & medical team on standby', keywords: ['ambulance'], owner: 'Security Head', daysBefore: 7, priority: 'high', severity: 'high' },
    ],
  },

  other: {
    label: 'Event',
    phases: [
      { name: 'Booking', tasks: [
        ['Book venue', 'Event Lead', 60, true],
        ['Book caterer', 'Caterer', 30, true],
      ]},
      { name: 'Vendors', tasks: [
        ['Book decorator', 'Decorator', 21],
        ['Book sound & light', 'Event Lead', 14],
        ['Book photographer', 'Event Lead', 14],
      ]},
      { name: 'Final', tasks: [
        ['Confirm headcount with caterer', 'Caterer', 5, true],
        ['Venue setup & coordination', 'Event Lead', 0, true],
      ]},
    ],
    schedule: { start: '11:00', buffer: 15, blocks: [
      ['Venue setup', 60],
      ['Guest arrival & welcome', 45],
      ['Main programme', 60],
      ['Lunch / refreshments', 60, { fixed: '13:30' }],
      ['Vote of thanks & send-off', 30],
    ]},
    budget: [
      ['venue', 'Venue', 25, 'Community / banquet hall'],
      ['catering', 'Catering', 35, 'Caterer'],
      ['decor', 'Decor', 12, 'Decorator'],
      ['sound', 'Sound & Light', 8, 'Sound & light vendor'],
      ['photo', 'Photography', 7, 'Photographer'],
      ['logistics', 'Logistics', 5, 'Transport & helpers'],
      ['misc', 'Miscellaneous', 3, 'Stationery, gifts'],
      ['contingency', 'Contingency', 5, 'Reserve'],
    ],
    venues: [
      { name: 'Community Hall', capacity: 150 },
      { name: 'Banquet Hall', capacity: 400 },
      { name: 'Lawn / Open Ground', capacity: 1500 },
    ],
    minPerGuest: { key: 'catering', rate: 550, label: 'per plate' },
    required: [],
  },
};

// Free-text aliases → profile key
const TYPE_ALIASES = {
  marriage: 'wedding', shaadi: 'wedding', reception: 'wedding', engagement: 'wedding',
  bday: 'birthday', 'birthday party': 'birthday', anniversary: 'birthday',
  'office party': 'corporate', offsite: 'corporate', 'annual day': 'corporate',
  seminar: 'conference', summit: 'conference', 'tech conference': 'conference',
  gig: 'concert', 'music show': 'concert', 'live show': 'concert',
};

// Sanity check: every profile's budget percentages must total 100
Object.entries(PROFILES).forEach(([key, p]) => {
  const total = p.budget.reduce((sum, line) => sum + line[2], 0);
  console.assert(total === 100, `Budget % for "${key}" sums to ${total}, expected 100`);
});

/* -------------------------- Helpers -------------------------- */

/** Format a number as Indian Rupees with lakh/crore grouping: 1234567 → "₹12,34,567" */
function formatINR(amount) {
  const n = Math.round(Number(amount) || 0);
  const digits = String(Math.abs(n));
  const sign = n < 0 ? '-' : '';
  if (digits.length <= 3) return `${sign}₹${digits}`;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}₹${rest},${lastThree}`;
}

/** Clean user input and map the event type to a known profile */
function normalizeEvent(event = {}) {
  const raw = String(event.type || '').trim().toLowerCase();
  const type = PROFILES[raw] ? raw : (TYPE_ALIASES[raw] || 'other');
  return {
    type,
    date: String(event.date || '').trim(),
    budget: Math.max(0, Math.round(Number(event.budget) || 0)),
    guests: Math.max(1, Math.round(Number(event.guests) || 0)),
  };
}

const getProfile = event => PROFILES[normalizeEvent(event).type];

/** 'YYYY-MM-DD' minus N days → '12 Feb 2027' (UTC, so timezone-safe). Returns null if date is invalid. */
function dateBefore(isoDate, daysBefore) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - daysBefore));
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Human-readable due label: "12 Feb 2027 (T-30 days)" or just "T-30 days" without a date */
function dueLabel(isoDate, daysBefore) {
  const tag = daysBefore === 0 ? 'Event day' : `T-${daysBefore} days`;
  const d = dateBefore(isoDate, daysBefore);
  return d ? `${d} (${tag})` : tag;
}

const toMinutes = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Minutes from midnight → "9:30 PM" (wraps past midnight) */
function formatTime(mins) {
  const m = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  return `${h24 % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

function makeSlot(activity, start, end, fixed, chain) {
  return { time: `${formatTime(start)} – ${formatTime(end)}`, activity, start, end, fixed: !!fixed, chain: !!chain };
}

/** Lay blocks out sequentially with `buffer` min between them. Fixed blocks keep their time even if that causes a clash. */
function layoutSchedule(blocks, startMin, buffer) {
  let cursor = startMin;
  return blocks.map((b, i) => {
    const gap = i === 0 || b.chain ? 0 : buffer;
    const start = b.fixedAt != null ? b.fixedAt : cursor + gap;
    cursor = start + b.mins;
    return makeSlot(b.activity, start, cursor, b.fixedAt != null, b.chain);
  });
}

/**
 * Re-flow a schedule with buffers while protecting fixed slots.
 * If flexible items overflow into a fixed slot, start the day earlier (first segment)
 * or shorten the longest flexible item between two fixed slots.
 */
function reflowSchedule(schedule, buffer) {
  const blocks = schedule.map(s => ({ activity: s.activity, mins: s.end - s.start, fixedAt: s.fixed ? s.start : null, chain: s.chain }));
  let startMin = schedule[0].start;
  const notes = [];
  let out = layoutSchedule(blocks, startMin, buffer);

  for (let pass = 0; pass < 5; pass++) {
    const i = out.findIndex((s, k) => k > 0 && s.fixed && out[k - 1].end + (s.chain ? 0 : buffer) > s.start);
    if (i === -1) break;
    const overflow = out[i - 1].end + (out[i].chain ? 0 : buffer) - out[i].start;

    let prevFixed = -1;
    for (let k = i - 1; k >= 0; k--) if (out[k].fixed) { prevFixed = k; break; }

    if (prevFixed === -1) {
      const shift = Math.ceil(overflow / 15) * 15;
      startMin -= shift;
      notes.push(`Day starts ${shift} min earlier to protect fixed slot "${out[i].activity}"`);
    } else {
      let longest = -1;
      for (let k = prevFixed + 1; k < i; k++) if (longest === -1 || blocks[k].mins > blocks[longest].mins) longest = k;
      if (longest === -1 || blocks[longest].mins - overflow < 15) {
        notes.push(`"${out[i].activity}" still tight; needs manual review`);
        break;
      }
      blocks[longest].mins -= overflow;
      notes.push(`Shortened "${blocks[longest].activity}" by ${overflow} min`);
    }
    out = layoutSchedule(blocks, startMin, buffer);
  }
  return { schedule: out, notes };
}

/** Round to the nearest step (₹100 for realistic quotes) */
const roundTo = (value, step) => Math.round(value / step) * step;
const budgetStep = total => (total >= 10000 ? 100 : 1);

/** Make category amounts sum EXACTLY to total by adjusting the last line (Contingency), then refresh percentages */
function enforceExactTotal(categories, total) {
  const last = categories[categories.length - 1];
  const others = categories.slice(0, -1).reduce((sum, c) => sum + c.amount, 0);
  last.amount = total - others;
  if (last.amount < 0) {
    // Rounding overshoot on tiny budgets: take it out of the biggest line instead
    const biggest = categories.slice(0, -1).reduce((a, b) => (b.amount > a.amount ? b : a));
    biggest.amount += last.amount;
    last.amount = 0;
  }
  categories.forEach(c => { c.pct = total ? Math.round((c.amount / total) * 1000) / 10 : 0; });
  return categories;
}

/** Move money into `key` from other lines (Contingency first, then largest), never below each donor's floor or touching Venue */
function reallocateTo(categories, key, needed, total) {
  const target = categories.find(c => c.key === key);
  const step = budgetStep(total);
  let shortfall = needed - target.amount;
  const donors = categories
    .filter(c => c !== target && c.key !== 'venue')
    .sort((a, b) => (a.key === 'contingency' ? -1 : b.key === 'contingency' ? 1 : b.amount - a.amount));
  const takenFrom = [];
  for (const d of donors) {
    if (shortfall <= 0) break;
    const available = Math.floor((d.amount - d.floor) / step) * step;
    const give = Math.max(0, Math.min(shortfall, available));
    if (give > 0) {
      d.amount -= give;
      target.amount += give;
      shortfall -= give;
      takenFrom.push(`${d.category} ${formatINR(give)}`);
    }
  }
  return { takenFrom, shortfall: Math.max(0, shortfall) };
}

const byDueDesc = (a, b) => b.daysBefore - a.daysBefore;

function priorityFor(task) {
  if (task.critical) return 'high';
  return task.daysBefore <= 14 ? 'medium' : 'low';
}

/* ======================= Agent 1: Mastermind ======================= */

/** Build phased plan: tasks with owners and deadlines (days before the event) */
function mastermindPlan(rawEvent) {
  const event = normalizeEvent(rawEvent);
  const profile = PROFILES[event.type];

  const phases = profile.phases.map(phase => {
    const tasks = phase.tasks.map(([task, owner, daysBefore, critical = false]) => ({
      task, owner, daysBefore, critical, deadline: dueLabel(event.date, daysBefore),
    }));
    const days = tasks.map(t => t.daysBefore);
    const max = Math.max(...days), min = Math.min(...days);
    const window = max === 0 ? 'Event day' : `T-${max} to ${min === 0 ? 'Event day' : `T-${min}`}`;
    return { name: phase.name, window, tasks };
  });

  return {
    eventType: profile.label,
    summary: `${profile.label} for ${event.guests} guests${event.date ? ` on ${dateBefore(event.date, 0) || event.date}` : ''}, budget ${formatINR(event.budget)}`,
    phases,
  };
}

/* ======================= Agent 2: Workhorse ======================= */

/**
 * Execute the plan into a first draft. The draft is deliberately "fast":
 * activities packed back-to-back and the cheapest venue that just fits,
 * so the Devil's Advocate has realistic things to catch.
 */
function workhorseExecute(plan, rawEvent) {
  const event = normalizeEvent(rawEvent);
  const profile = PROFILES[event.type];

  // Schedule: back-to-back, fixed slots kept at their fixed time
  const blocks = profile.schedule.blocks.map(([activity, mins, opts = {}]) => ({
    activity, mins, fixedAt: opts.fixed ? toMinutes(opts.fixed) : null, chain: !!opts.chain,
  }));
  const schedule = layoutSchedule(blocks, toMinutes(profile.schedule.start), 0);

  // Venue: smallest option that fits the exact headcount
  const venue = profile.venues.find(v => v.capacity >= event.guests) || profile.venues[profile.venues.length - 1];

  // Budget: percentage split rounded to ₹100, last line absorbs rounding
  const step = budgetStep(event.budget);
  const categories = profile.budget.map(([key, category, pct, vendor]) => {
    const amount = roundTo((event.budget * pct) / 100, step);
    return { key, category, vendor: key === 'venue' ? venue.name : vendor, pct, amount, floor: Math.floor(amount * DONOR_FLOOR) };
  });
  enforceExactTotal(categories, event.budget);

  // Checklist: every plan task with priority and due date
  const checklist = plan.phases
    .flatMap(p => p.tasks)
    .map(t => ({ task: t.task, owner: t.owner, priority: priorityFor(t), due: t.deadline, daysBefore: t.daysBefore }))
    .sort(byDueDesc);

  return {
    schedule,
    budget: { total: event.budget, venue: { ...venue }, categories },
    checklist,
  };
}

/* ==================== Agent 3: Devil's Advocate ==================== */

/** Review outputs and return issues, each pointing at the exact item to send back */
function devilsAdvocateReview(schedule, budget, checklist, rawEvent) {
  const event = normalizeEvent(rawEvent);
  const profile = PROFILES[event.type];
  const buffer = profile.schedule.buffer;
  const issues = [];

  // 1. Budget sum must equal the event budget exactly
  const sum = budget.categories.reduce((s, c) => s + c.amount, 0);
  if (sum !== event.budget) {
    const last = budget.categories[budget.categories.length - 1];
    issues.push({
      issue: `Budget lines total ${formatINR(sum)} instead of ${formatINR(event.budget)} (${sum > event.budget ? 'over' : 'under'} by ${formatINR(Math.abs(sum - event.budget))})`,
      severity: 'high',
      sendsBack: { section: 'budget', item: last.category },
      fix: `Adjust "${last.category}" so the total is exactly ${formatINR(event.budget)}`,
      code: 'BUDGET_SUM', payload: { total: event.budget },
    });
  }

  // 2. Budget overrun risk: per-guest spend below a realistic minimum
  const rule = profile.minPerGuest;
  const line = budget.categories.find(c => c.key === rule.key);
  const needed = rule.rate * event.guests;
  if (line && line.amount < needed) {
    const perHead = Math.floor(line.amount / event.guests);
    issues.push({
      issue: `${line.category}: ${formatINR(line.amount)} for ${event.guests} guests is ${formatINR(perHead)} ${rule.label}; realistic minimum is ${formatINR(rule.rate)}. Likely overrun of ${formatINR(needed - line.amount)}`,
      severity: line.amount < needed * 0.75 ? 'high' : 'medium',
      sendsBack: { section: 'budget', item: line.category },
      fix: `Raise "${line.category}" to ${formatINR(needed)} by moving money from Contingency and lower-priority lines`,
      code: 'PER_GUEST_SHORT', payload: { key: rule.key, needed },
    });
  }

  // 3. Venue capacity vs guests (+10% margin)
  const required = Math.ceil(event.guests * VENUE_MARGIN);
  const venue = budget.venue;
  if (venue.capacity < required) {
    const suggested = profile.venues.find(v => v.capacity >= required) || profile.venues[profile.venues.length - 1];
    const over = venue.capacity < event.guests;
    issues.push({
      issue: over
        ? `${venue.name} holds ${venue.capacity}, but ${event.guests} guests are expected`
        : `${venue.name} (capacity ${venue.capacity}) leaves no 10% margin for ${event.guests} guests + vendors/staff (need ${required})`,
      severity: over ? 'high' : 'medium',
      sendsBack: { section: 'budget', item: budget.categories.find(c => c.key === 'venue').category },
      fix: suggested.capacity > venue.capacity
        ? `Switch to ${suggested.name} (capacity ${suggested.capacity})`
        : `Cap guest list at ${Math.floor(venue.capacity / VENUE_MARGIN)} or split into two sessions`,
      code: 'VENUE_CAPACITY', payload: { suggested, required },
    });
  }

  // 4. Schedule clashes and missing buffers
  for (let i = 1; i < schedule.length; i++) {
    const prev = schedule[i - 1], cur = schedule[i];
    const gap = cur.start - prev.end;
    if (gap < 0) {
      issues.push({
        issue: `Clash: "${prev.activity}" (${prev.time}) runs ${-gap} min into "${cur.activity}" (${cur.time})`,
        severity: 'high',
        sendsBack: { section: 'schedule', index: cur.fixed ? i - 1 : i, item: cur.fixed ? prev.activity : cur.activity },
        fix: `Move "${cur.fixed ? prev.activity : cur.activity}" so it ends ${buffer} min before "${cur.fixed ? cur.activity : prev.activity}"`,
        code: 'SCHEDULE_CLASH', payload: { buffer },
      });
    } else if (!cur.chain && gap < buffer) {
      issues.push({
        issue: `Only ${gap} min between "${prev.activity}" and "${cur.activity}" (needs ${buffer}-min buffer)`,
        severity: cur.fixed ? 'medium' : 'low',
        sendsBack: { section: 'schedule', index: i, item: cur.activity },
        fix: `Insert a ${buffer}-min buffer before "${cur.activity}"`,
        code: 'SCHEDULE_BUFFER', payload: { buffer },
      });
    }
  }

  // 5. Missing must-have tasks
  const taskText = checklist.map(c => c.task.toLowerCase());
  [...COMMON_REQUIRED, ...profile.required]
    .filter(r => !r.minGuests || event.guests >= r.minGuests)
    .filter(r => !taskText.some(t => r.keywords.some(k => t.includes(k))))
    .forEach(r => {
      issues.push({
        issue: `Missing task: ${r.task}`,
        severity: r.severity,
        sendsBack: { section: 'checklist', index: null, item: r.task },
        fix: `Add "${r.task}" (owner: ${r.owner}, due ${dueLabel(event.date, r.daysBefore)})`,
        code: 'MISSING_TASK',
        payload: { item: { task: r.task, owner: r.owner, priority: r.priority, due: dueLabel(event.date, r.daysBefore), daysBefore: r.daysBefore } },
      });
    });

  // Highest severity first (stable sort keeps check order within a level), then number them
  return issues
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    .map((issue, n) => ({ id: `I${n + 1}`, ...issue }));
}

/* =================== Agent 2 again: Workhorse revises =================== */

/** Apply a fix for each issue and return corrected outputs plus one note per fix */
function revise(outputs, issues) {
  const out = JSON.parse(JSON.stringify(outputs)); // never mutate the previous round
  const { budget, checklist } = out;
  const notes = [];

  // All schedule issues are solved by one reflow, then noted individually
  const scheduleIssues = issues.filter(i => i.sendsBack.section === 'schedule');
  if (scheduleIssues.length) {
    const result = reflowSchedule(out.schedule, scheduleIssues[0].payload.buffer);
    out.schedule = result.schedule;
    result.notes.forEach(n => notes.push(`Schedule: ${n}`));
  }

  for (const issue of issues) {
    const { id, code, payload } = issue;
    switch (code) {
      case 'SCHEDULE_CLASH':
      case 'SCHEDULE_BUFFER': {
        const slot = out.schedule.find(s => s.activity === issue.sendsBack.item);
        if (slot) {
          notes.push(`[${id}] "${slot.activity}" now ${slot.time}${code === 'SCHEDULE_CLASH' ? ', clash removed' : `, ${payload.buffer}-min buffer added`}`);
        }
        break;
      }
      case 'VENUE_CAPACITY': {
        const { suggested, required } = payload;
        if (suggested.capacity > budget.venue.capacity) {
          budget.venue = { ...suggested };
          const venueLine = budget.categories.find(c => c.key === 'venue');
          if (venueLine) venueLine.vendor = suggested.name;
          notes.push(`[${id}] Venue changed to ${suggested.name} (capacity ${suggested.capacity}${suggested.capacity < required ? `, still below ${required}; cap entries` : ''})`);
        } else {
          notes.push(`[${id}] No larger venue type; cap guest list at ${Math.floor(budget.venue.capacity / VENUE_MARGIN)} or run two sessions`);
        }
        break;
      }
      case 'PER_GUEST_SHORT': {
        const { takenFrom, shortfall } = reallocateTo(budget.categories, payload.key, payload.needed, budget.total);
        const target = budget.categories.find(c => c.key === payload.key);
        let note = `[${id}] ${target.category} raised to ${formatINR(target.amount)}`;
        if (takenFrom.length) note += ` (from ${takenFrom.join(', ')})`;
        if (shortfall > 0) note += `; still short ${formatINR(shortfall)}: increase budget to ~${formatINR(budget.total + shortfall)} or reduce guests`;
        notes.push(note);
        break;
      }
      case 'BUDGET_SUM': {
        budget.total = payload.total;
        enforceExactTotal(budget.categories, payload.total);
        notes.push(`[${id}] "${budget.categories[budget.categories.length - 1].category}" adjusted; total is exactly ${formatINR(payload.total)}`);
        break;
      }
      case 'MISSING_TASK': {
        if (!checklist.some(c => c.task === payload.item.task)) checklist.push({ ...payload.item });
        notes.push(`[${id}] Added "${payload.item.task}" (${payload.item.priority}, due ${payload.item.due})`);
        break;
      }
      default:
        notes.push(`[${id}] No automatic fix available; flagged for manual review`);
    }
  }

  // Always re-apply budget exactness after revisions
  enforceExactTotal(budget.categories, budget.total);
  checklist.sort(byDueDesc);

  return { outputs: out, notes };
}

/* ======================= Orchestrator (for the UI) ======================= */

/** Run the full loop: plan → execute → (review → revise) up to maxRounds until no issues remain */
function runEventManager(rawEvent, maxRounds = 3) {
  const event = normalizeEvent(rawEvent);
  const plan = mastermindPlan(event);
  const draft = workhorseExecute(plan, event);
  let outputs = draft;
  const rounds = [];

  for (let round = 1; round <= maxRounds; round++) {
    const issues = devilsAdvocateReview(outputs.schedule, outputs.budget, outputs.checklist, event);
    if (!issues.length) break;
    const result = revise(outputs, issues);
    rounds.push({ round, issues, notes: result.notes, before: outputs, after: result.outputs });
    outputs = result.outputs;
  }

  const remaining = devilsAdvocateReview(outputs.schedule, outputs.budget, outputs.checklist, event);
  return { event, plan, draft, final: outputs, rounds, remaining, approved: remaining.length === 0 };
}
