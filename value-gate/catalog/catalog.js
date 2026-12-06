// The 40 colleges on the front screen. Only the ones in data.js can be picked. Assistant's draft list, not checked against a ranking.
const CUNY = "City University of New York", NYC = "Private, New York City", NY = "Private, elsewhere in New York",
      SUNY = "State University of New York", NJ = "New Jersey", CT = "Connecticut";
// [key, name, short names, NYC & tri-state area, "private" | "public" if top]
const CATALOG = [
  ["baruch", "Baruch College", ["CUNY"], CUNY],
  ["hunter", "Hunter College", ["CUNY"], CUNY],
  ["city-college", "The City College of New York", ["CUNY", "CCNY"], CUNY],
  ["brooklyn", "Brooklyn College", ["CUNY"], CUNY],
  ["queens", "Queens College", ["CUNY"], CUNY],
  ["john-jay", "John Jay College of Criminal Justice", ["CUNY"], CUNY],
  ["nyu", "New York University", ["NYU"], NYC],
  ["fordham", "Fordham University", [], NYC],
  ["barnard", "Barnard College", [], NYC],
  ["st-johns", "St. John's University", ["SJU"], NYC],
  ["columbia", "Columbia University", [], NYC, "private"],
  ["cornell", "Cornell University", [], NY],
  ["syracuse", "Syracuse University", [], NY],
  ["rochester", "University of Rochester", [], NY],
  ["stony-brook", "Stony Brook University", ["SUNY"], SUNY],
  ["binghamton", "Binghamton University", ["SUNY"], SUNY],
  ["buffalo", "University at Buffalo", ["SUNY", "UB"], SUNY],
  ["rutgers", "Rutgers University–New Brunswick", [], NJ],
  ["njit", "New Jersey Institute of Technology", ["NJIT"], NJ],
  ["princeton", "Princeton University", [], NJ, "private"],
  ["uconn", "University of Connecticut", ["UConn"], CT],
  ["wesleyan", "Wesleyan University", [], CT],
  ["yale", "Yale University", [], CT, "private"],
  ["mit", "Massachusetts Institute of Technology", ["MIT"], null, "private"],
  ["harvard", "Harvard University", [], null, "private"],
  ["stanford", "Stanford University", [], null, "private"],
  ["penn", "University of Pennsylvania", ["Penn", "UPenn"], null, "private"],
  ["duke", "Duke University", [], null, "private"],
  ["uchicago", "University of Chicago", ["UChicago"], null, "private"],
  ["northwestern", "Northwestern University", [], null, "private"],
  ["michigan", "University of Michigan", ["UMich"], null, "public"],
  ["berkeley", "University of California, Berkeley", ["UC Berkeley", "Cal"], null, "public"],
  ["ucla", "University of California, Los Angeles", ["UCLA"], null, "public"],
  ["ucsd", "University of California, San Diego", ["UC San Diego", "UCSD"], null, "public"],
  ["uva", "University of Virginia", ["UVA"], null, "public"],
  ["unc", "University of North Carolina at Chapel Hill", ["UNC"], null, "public"],
  ["georgia-tech", "Georgia Institute of Technology", ["Georgia Tech"], null, "public"],
  ["ut-austin", "University of Texas at Austin", ["UT Austin"], null, "public"],
  ["florida", "University of Florida", ["UF"], null, "public"],
  ["uw-madison", "University of Wisconsin–Madison", ["UW Madison"], null, "public"],
].map(([key, name, aka, local, top]) => ({ key, name, aka, local, top: top || null }));

const norm = s => s.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function searchCatalog(query) {
  const q = norm(query);
  return q ? CATALOG.filter(c => [c.name, ...c.aka].some(n => norm(n).includes(q))) : [];
}

if (typeof window !== "undefined") window.CATALOG = CATALOG;

if (typeof require !== "undefined" && require.main === module) {
  const assert = require("assert");
  assert.strictEqual(CATALOG.length, 40, "40 colleges");
  assert.strictEqual(new Set(CATALOG.map(c => c.key)).size, 40, "unique keys");
  assert.strictEqual(CATALOG.filter(c => c.local).length, 23, "NYC & tri-state");
  assert.strictEqual(CATALOG.filter(c => c.top === "private").length, 10, "top private");
  assert.strictEqual(CATALOG.filter(c => c.top === "public").length, 10, "top public");
  global.window = {};
  require("./data.js");
  for (const k of Object.keys(window.COLLEGES)) assert(CATALOG.some(c => c.key === k), `${k} is in the catalog`);
  const names = q => searchCatalog(q).map(c => c.name);
  assert.deepStrictEqual(names("MIT"), ["Massachusetts Institute of Technology"]);
  assert.deepStrictEqual(names("st johns"), ["St. John's University"]);
  assert.strictEqual(names("cuny").length, 6);
  assert.strictEqual(names("suny").length, 3);
  assert.deepStrictEqual(names("hofstra"), []);
  assert.deepStrictEqual(names(""), []);
  console.log("catalog.js self-check passed");
}
