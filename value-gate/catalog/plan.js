// The plan is computed from (colleges + picks + checkmarks + visits + today), never stored.
const SOON_DAYS = 14;
// Head start before the school's application deadline, in days (Griffin, 2026-11-28). Anything unlisted: 4 weeks (approved 2026-11-30).
const HEAD_START = { "essay-personal": 56, "essay-school": 42, rec: 28, counselor: 28, start: 28, transcript: 28, testing: 14, fee: 14 };
const DEFAULT_HEAD_START = 28;
const SHARED_ALL = ["fafsa", "css"]; // one task across every school
const SHARED_CA = ["start", "essay-personal", "rec", "counselor", "transcript"]; // one task across Common App schools
const SHARED_NAMES = { fafsa: "FAFSA", css: "CSS Profile", start: "Start Common App", "essay-personal": "Personal essay",
                       rec: "Teacher rec", counselor: "Counselor report", transcript: "Transcript" };

function addDays(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const isAll = r => /\ball\b/i.test(r);

// Rounds a student can pick = rounds named on its general (non-program, non-info) deadline items.
function roundsFor(college) {
  const seen = [];
  for (const i of college.items)
    if (i.category === "deadline" && i.kind !== "info" && !i.program && i.round && !isAll(i.round) && !i.round.includes("/") && !seen.includes(i.round)) seen.push(i.round);
  return seen;
}

// Special programs named in the data (run-3 field; run-2 data has none).
function programsFor(college) {
  return [...new Set(college.items.map(i => i.program).filter(Boolean))];
}

function appliesTo(item, round, program) {
  if (item.program && item.program !== program) return false;
  if (!item.round || isAll(item.round)) return true;
  // ponytail: substring match on round labels; breaks if a school names rounds inconsistently
  return item.round.toLowerCase().includes(round.toLowerCase());
}

// Every task item the student's picks apply to, with its effective date and type.
function itemsFor(colleges, labels, state) {
  const out = [];
  for (const [school, pick] of Object.entries(state.picks)) {
    colleges[school].items.forEach((raw, idx) => {
      if (raw.kind === "info" || !appliesTo(raw, pick.round, pick.program || null)) return;
      const id = `${school}:${idx}`, tag = labels[id] || {}, change = state.changes[id];
      out.push({ ...raw, id, school, label: tag.label || raw.name, soft: !!tag.soft, types: [].concat(tag.type || "other"),
                 due_date: change ? change.due_date : raw.due_date, change });
    });
  }
  return out;
}

// state = { picks, done: {"task|item": visit}, changes: {item: {due_date, was, seen}}, known: {item: visit}, visit, today }

// Every reload is a new visit (Griffin, 2026-11-30).
function newVisit(state) { state.visit += 1; }

// Record what the student is seeing now, so "new" and "it was" last exactly one visit.
function see(colleges, labels, state) {
  const first = !state.known;
  state.known = state.known || {};
  for (const i of itemsFor(colleges, labels, state))
    if (!(i.id in state.known)) state.known[i.id] = first ? 0 : state.visit; // everything is visible on day one, not "new"
  for (const c of Object.values(state.changes)) if (c.seen == null) c.seen = state.visit;
}

function applyChange(colleges, state, id, due_date) {
  const [school, idx] = id.split(":");
  const prev = state.changes[id];
  const was = prev ? prev.due_date : colleges[school].items[idx].due_date;
  // Remember which tasks had been ticked, so only those read as reopened. A second move in the same visit keeps them.
  const ticked = prev && (prev.seen == null || prev.seen === state.visit) ? [...(prev.ticked || [])] : [];
  for (const k of Object.keys(state.done)) if (k.endsWith(`|${id}`)) { ticked.push(k.split("|")[0]); delete state.done[k]; } // a changed date reopens the task
  state.changes[id] = { due_date, was, seen: null, ticked };
}

function check(state, task, on) {
  for (const m of task.members) {
    const k = `${task.key}|${m.id}`;
    if (!on) delete state.done[k];
    else if (!(k in state.done)) state.done[k] = state.visit;
  }
}

function buildPlan(colleges, labels, commonApp, state, today) {
  const items = itemsFor(colleges, labels, state);
  // A school's application deadline = its earliest submit date; undated tasks are timed against it.
  const appDue = {};
  for (const i of items)
    if (i.types.includes("submit") && i.due_date && (!appDue[i.school] || i.due_date < appDue[i.school])) appDue[i.school] = i.due_date;

  const groups = new Map();
  for (const i of items) {
    const shared = i.types.filter(t => SHARED_ALL.includes(t) || (SHARED_CA.includes(t) && commonApp[i.school]));
    for (const key of shared.length ? shared : [i.id]) {
      if (!groups.has(key)) groups.set(key, { key, shared: shared.length > 0, name: shared.length ? SHARED_NAMES[key] : i.label, members: [] });
      groups.get(key).members.push(i);
    }
  }

  const rank = { due: 0, suggested: 1, before: 2 };
  const dateOf = m => m.due_date ? { date: m.due_date, kind: m.soft ? "suggested" : "due" }
                    : appDue[m.school] ? { date: appDue[m.school], kind: "before" } : null;
  const tasks = [...groups.values()].map(g => {
    const isDone = m => `${g.key}|${m.id}` in state.done;
    const checked = g.members.every(isDone);
    const pending = checked ? g.members : g.members.filter(m => !isDone(m));
    const qualifies = m => {
      if (m.due_date) return m.due_date <= addDays(today, SOON_DAYS);
      const type = g.shared ? g.key : m.types[0];
      return !!appDue[m.school] && today >= addDays(appDue[m.school], -(HEAD_START[type] || DEFAULT_HEAD_START));
    };
    const dates = pending.map(m => ({ m, ...dateOf(m) })).filter(d => d.date)
      .sort((a, b) => a.date.localeCompare(b.date) || rank[a.kind] - rank[b.kind]);
    // A real deadline that has passed outranks any earlier suggestion.
    const shown = dates.find(d => d.kind === "due" && d.date < today) || dates[0] || null;
    const changed = g.members.find(m => m.change && m.change.seen === state.visit);
    const isNew = g.members.some(m => state.visit > 0 && (state.known || {})[m.id] === state.visit);
    return {
      ...g, checked,
      filed: checked && g.members.every(m => state.done[`${g.key}|${m.id}`] < state.visit), // checked on an earlier visit
      column: isNew || changed || pending.some(qualifies) ? "todo" : "upcoming",
      schools: [...new Set(g.members.map(m => m.school))],
      date: shown && shown.date, kind: shown && shown.kind, passed: !!shown && shown.date < today,
      isNew, was: changed ? changed.change.was : null,
      reopened: g.members.some(m => m.change && m.change.seen === state.visit && (m.change.ticked || []).includes(g.key)),
      unconfirmed: pending.some(m => m.status !== "confirmed"),
    };
  }).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.name.localeCompare(b.name));

  const card = (key, name, own, covering) => {
    const todo = own.filter(t => !t.filed && t.column === "todo");
    const upcoming = own.filter(t => !t.filed && t.column === "upcoming");
    const open = todo.filter(t => !t.checked);
    const missed = open.filter(t => t.kind === "due" && t.passed);
    const nextDue = covering.filter(t => !t.checked).flatMap(t => t.members.filter(m => m.school === key))
      .filter(m => m.due_date && !m.soft && m.due_date >= today).map(m => m.due_date).sort()[0] || null;
    const needs = key === "shared" ? own : covering; // every task this card needs, shared and later ones included
    const doneCount = needs.filter(t => t.checked).length;
    return {
      key, name, doneCount, totalCount: needs.length, todo, upcoming, done: own.filter(t => t.filed), shared: key === "shared" ? [] : covering.filter(t => t.shared),
      count: open.length, upcomingCount: upcoming.filter(t => !t.checked).length,
      catchUp: open.filter(t => t.kind === "suggested" && t.passed).length,
      missed: missed.length ? missed[0].date : null,
      newCount: open.filter(t => t.isNew).length, changedCount: open.filter(t => t.was).length,
      nextDue, allDone: doneCount === needs.length,
    };
  };
  const shared = tasks.filter(t => t.shared);
  const cards = Object.keys(state.picks).map(k =>
    card(k, colleges[k].college, tasks.filter(t => !t.shared && t.schools[0] === k), tasks.filter(t => t.schools.includes(k))));
  if (shared.length) cards.unshift(card("shared", "Shared", shared, []));
  return { cards, tasks };
}

if (typeof module !== "undefined") {
  module.exports = { buildPlan, itemsFor, roundsFor, programsFor, appliesTo, addDays, newVisit, see, applyChange, check };
  if (require.main === module) selfCheck();
}

// Synthetic student: every school's application deadline is Feb 1 2027, walked through fixed dates.
function selfCheck() {
  const assert = require("assert");
  const C = {}, L = {};
  const school = (key, list) => {
    C[key] = { college: key.toUpperCase(), items: [] };
    list.forEach(([type, due_date, soft], idx) => {
      C[key].items.push({ name: type, category: "other", kind: "task", program: null, round: null, due_date: due_date || null, source_url: "u", status: "confirmed" });
      L[`${key}:${idx}`] = { type, soft: !!soft, label: `${type} ${key}` };
    });
  };
  const common = [["start"], ["essay-personal"], ["rec"], ["transcript"], ["essay-school"], ["fee"], ["submit", "2027-02-01"], ["fafsa", "2026-12-10", true]];
  school("a", common);
  school("b", [...common, ["css", "2026-12-10", true]]);
  school("c", [["transcript"], ["submit", "2027-02-01"], ["fafsa"]]); // not on Common App
  const CA = { a: true, b: true, c: false };
  const state = { picks: { a: { round: "RD" }, b: { round: "RD" }, c: { round: "RD" } }, done: {}, changes: {}, visit: 1 };
  see(C, L, state);
  const plan = today => buildPlan(C, L, CA, state, today);
  const card = (p, key) => p.cards.find(c => c.key === key);
  const todoKeys = today => plan(today).tasks.filter(t => t.column === "todo").map(t => t.key).sort();
  const task = (today, key) => plan(today).tasks.find(t => t.key === key);

  assert.deepStrictEqual(todoKeys("2026-11-28"), ["css", "fafsa"], "Nov 28 shows only aid items");
  for (const [key, day] of [["essay-personal", "2026-12-07"], ["a:4", "2026-12-21"], ["b:4", "2026-12-21"], ["transcript", "2027-01-04"], ["c:0", "2027-01-04"], ["a:5", "2027-01-18"]]) {
    assert.strictEqual(task(addDays(day, -1), key).column, "upcoming", `${key} not before ${day}`);
    assert.strictEqual(task(day, key).column, "todo", `${key} arrives ${day}`);
  }

  // Shared tasks: counted once, checked off for every school they cover, non-Common App stays separate.
  let p = plan("2027-01-04");
  const listed = p.cards.flatMap(c => [...c.todo, ...c.upcoming, ...c.done]).map(t => t.key);
  assert.strictEqual(listed.length, new Set(listed).size, "no task is listed on two cards");
  assert.deepStrictEqual(task("2027-01-04", "transcript").schools, ["a", "b"]);
  assert(card(p, "c").todo.some(t => t.key === "c:0") && card(p, "c").shared.every(t => t.key === "fafsa"), "non-Common App school keeps its own transcript");
  const before = card(p, "shared").count;
  check(state, task("2027-01-04", "transcript"), true);
  p = plan("2027-01-04");
  assert.strictEqual(card(p, "shared").count, before - 1, "count drops at once");
  assert(card(p, "shared").todo.some(t => t.key === "transcript" && t.checked), "stays in place, checked, this visit");
  for (const k of ["a", "b"]) assert(card(p, k).shared.find(t => t.key === "transcript").checked, `checked under ${k}`);

  // Next reload files it under Done; unchecking sends it back.
  newVisit(state); see(C, L, state);
  p = plan("2027-01-04");
  assert(card(p, "shared").done.some(t => t.key === "transcript") && !card(p, "shared").todo.some(t => t.key === "transcript"), "moves to Done on reload");
  check(state, task("2027-01-04", "transcript"), false);
  assert(card(plan("2027-01-04"), "shared").todo.some(t => t.key === "transcript"), "unchecking returns it");

  // A changed date reopens a done item, marked "it was", until the next reload.
  check(state, task("2026-12-08", "a:6"), true);
  newVisit(state); see(C, L, state);
  assert(card(plan("2026-12-08"), "a").done.some(t => t.key === "a:6"));
  applyChange(C, state, "a:6", "2027-01-15"); see(C, L, state);
  let t = task("2026-12-08", "a:6");
  assert(t.column === "todo" && !t.checked && t.was === "2027-02-01" && t.date === "2027-01-15", "changed date returns marked 'it was'");
  assert.strictEqual(card(plan("2026-12-08"), "a").changedCount, 1);
  newVisit(state); see(C, L, state);
  t = task("2026-12-08", "a:6");
  assert(t.was === null && t.column === "upcoming", "'it was' clears on the next reload");

  // A new item is flagged for one visit.
  C.a.items.push({ ...C.a.items[0], name: "added" });
  newVisit(state); see(C, L, state);
  assert(task("2026-12-08", "a:8").isNew && task("2026-12-08", "a:8").column === "todo", "new item flagged");
  newVisit(state); see(C, L, state);
  assert(!task("2026-12-08", "a:8").isNew, "'new' clears on the next reload");

  // Passed dates: suggested = catch up; a real deadline outranks an earlier suggestion.
  assert.strictEqual(card(plan("2026-12-16"), "shared").catchUp, 2);
  assert.strictEqual(card(plan("2027-02-02"), "a").missed, "2027-01-15");

  // A school's progress and "All done" count every task it needs, shared and not-yet-due ones included.
  Object.assign(state, { done: {}, changes: {} });
  const all = () => plan("2026-11-28").tasks;
  all().filter(t => !t.shared && t.schools[0] === "c").forEach(t => check(state, t, true));
  let c = card(plan("2026-11-28"), "c");
  assert(!c.allDone, "a pending shared task keeps a school from 'All done'");
  assert.deepStrictEqual([c.doneCount, c.totalCount], [2, 3]);
  check(state, task("2026-11-28", "fafsa"), true);
  c = card(plan("2026-11-28"), "c");
  assert(c.allDone && c.doneCount === 3, "all done once the shared task is ticked");
  assert(!card(plan("2026-11-28"), "a").allDone, "not-yet-due tasks count");

  // "Changed since you last looked" = a ticked task that a moved date reopened, for one visit.
  Object.assign(state, { done: {} });
  check(state, task("2026-11-28", "a:6"), true);
  newVisit(state); see(C, L, state);
  applyChange(C, state, "a:6", "2027-01-20"); applyChange(C, state, "b:6", "2027-01-20"); see(C, L, state);
  assert(task("2026-11-28", "a:6").reopened, "a ticked task is labelled");
  const untouched = task("2026-11-28", "b:6");
  assert(untouched.was && !untouched.reopened, "a never-ticked task gets 'it was' but no label");
  applyChange(C, state, "a:6", "2027-01-22"); see(C, L, state);
  assert(task("2026-11-28", "a:6").reopened, "a second move in the same visit keeps the label");
  newVisit(state); see(C, L, state);
  assert(!task("2026-11-28", "a:6").reopened, "the label clears on the next reload");
  console.log("plan.js self-check passed");
}
