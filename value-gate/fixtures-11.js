// 11-school test set. Source, read 2026-11-30:
//   Common App requirements grid 2026-27, "Updated: 09-25-2026", https://content.commonapp.org/Files/ReqGrid.pdf
//   sha256 91c9631f4a4e3c199248cea328bc369368dafc183e9ad8834046a6b09928d551
// FROM THE GRID: [name, PDF page, RD deadline, US fee, personal essay required, teacher evaluations (0 = blank), counselor rec].
// NOT FROM THE GRID (test template, applied to every school): start Common App, high school transcript, FAFSA, none with a date.
// School-specific essays and aid dates are not in the grid, so this set has none.
const ROWS = [
  ["University of Michigan",   45, "2027-02-01", 75, true, 1, false],
  ["Syracuse University",      39, "2027-01-05", 85, true, 1, true],
  ["Boston University",         5, "2027-01-05", 80, true, 1, true],
  ["Northeastern University",  28, "2027-01-01", 75, true, 1, true],
  ["New York University",      27, "2027-01-05", 85, true, 0, false],
  ["Fordham University",       14, "2027-01-03", 80, true, 0, true],
  ["University of Rochester",  47, "2027-01-05", 50, true, 1, true],
  ["Cornell University",       10, "2027-01-02", 85, true, 2, true],
  ["Howard University",        17, "2027-02-01", 45, true, 1, true],
  ["Drexel University",        11, "2027-01-15", 65, true, 1, true],
  ["Pace University",          29, "2027-02-15", 50, true, 1, true],
];

const colleges = {}, labels = {}, commonApp = {}, picks = {};
ROWS.forEach(([name, page, deadline, fee, essay, teachers, counselor], n) => {
  const key = `s${n}`;
  const tasks = [
    ["submit", `Submit your ${name} application`, deadline],
    ["fee", `Pay the $${fee} fee`],
    essay && ["essay-personal", "Common App personal essay"],
    teachers && ["rec", `Teacher evaluations: ${teachers}`],
    counselor && ["counselor", "Counselor recommendation"],
    ["start", "Start Common App"],
    ["transcript", "High school transcript"],
    ["fafsa", "FAFSA"],
  ].filter(Boolean);
  colleges[key] = { college: name, items: tasks.map(([, label, due], i) => {
    labels[`${key}:${i}`] = { type: tasks[i][0], label };
    return { name: label, category: "other", kind: "task", program: null, round: null, due_date: due || null,
             source_url: "https://content.commonapp.org/Files/ReqGrid.pdf", status: "confirmed", page };
  }) };
  commonApp[key] = true;
  picks[key] = { round: "Regular Decision" };
});

module.exports = { colleges, labels, commonApp, picks };
