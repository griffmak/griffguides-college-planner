"""Build 35 feasibility proof: can an AI read a school's own pages and return deadlines with quotes? Prototype, not a finished product.

  python3 feasibility.py selftest            # free: planner self-check
  python3 feasibility.py extract  RUN_DIR    # PAID: Sonnet 5.5, $4 ceiling
  python3 feasibility.py extract  RUN_DIR KEY  # PAID: one college only, $1.50 ceiling
  python3 feasibility.py check    RUN_DIR    # free: quote-vs-page comparison
  python3 feasibility.py change   RUN_DIR    # free fingerprints + one small PAID re-read
"""
import datetime as dt
import hashlib
import html
import json
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

MODEL = "claude-sonnet-5-5"
CEILING = 4.00
ALLOWANCE = 1.20  # per-college allowance checked before starting each college
ONE_COLLEGE_CEILING = 1.50  # Griffin-approved John Jay-only re-read, 2026-11-27; checked between turns, so one turn can overshoot
PRICE = {"in": 2.00, "cache_w": 2.50, "cache_r": 0.10, "out": 10.00, "search": 0.01}  # $/MTok, $/search (2026-11-26)
TODAY = dt.date(2026, 11, 26)
COLLEGES = {
    "michigan": ("University of Michigan", ["umich.edu"]),
    "syracuse": ("Syracuse University", ["syracuse.edu", "syr.edu"]),
    "john-jay": ("John Jay College of Criminal Justice (CUNY)", ["cuny.edu"]),  # ponytail: cuny.edu also admits other CUNY colleges' pages
}
CATEGORIES = ["application", "deadline", "financial_aid", "testing", "essay", "recommendation", "other"]
LEAD_DAYS = {"essay": 21, "recommendation": 21, "application": 14, "financial_aid": 14}  # default 7

PROMPT = """Research first-year (freshman) undergraduate admission to {name} for students applying now (fall 2027 entry).
Use ONLY the college's official website. Find: how to apply (application platform), every application deadline by round,
required and optional materials (essays, recommendations, transcripts, testing policy), and financial-aid forms and their dates
(FAFSA, CSS Profile if required, fee waivers, any school-specific aid form).

Rules:
- Every item needs the exact page URL it came from and a short verbatim quote from that page supporting it.
- If the page is for a different admission cycle, is ambiguous, or you could not find a supporting quote, set status "unconfirmed".
- Never fill gaps from memory.
- "kind": "task" if the student must do, submit, sign or pay something; "info" if it is a policy or fact with nothing to do
  (e.g. "test-optional", "application opens Aug 1").
- "program": null if it applies to every first-year applicant; otherwise the specific school, major or program it applies to
  only (e.g. a music, theatre, architecture or engineering school).
- If the name or quote states a date, due_date must be that date, not null. If the page omits the year, use the year that
  fits the fall 2027 cycle and set status "unconfirmed".

End your reply with one ```json code block, exactly this shape:
{{"college": "{name}", "items": [{{"name": str, "category": one of {cats}, "kind": "task" | "info", "program": str or null,
 "round": str or null, "due_date": "YYYY-MM-DD" or null, "source_url": str, "evidence_quote": str,
 "status": "confirmed" | "unconfirmed"}}], "notes": str}}"""


def cost(usage) -> float:
    g = lambda k: getattr(usage, k, 0) or 0
    stu = getattr(usage, "server_tool_use", None)
    searches = (getattr(stu, "web_search_requests", 0) or 0) if stu else 0
    return (g("input_tokens") * PRICE["in"] + g("cache_creation_input_tokens") * PRICE["cache_w"]
            + g("cache_read_input_tokens") * PRICE["cache_r"] + g("output_tokens") * PRICE["out"]) / 1e6 + searches * PRICE["search"]


def page_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (feasibility-check)"})
    raw = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
    raw = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", raw)
    return norm(html.unescape(re.sub(r"<[^>]+>", " ", raw)))


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("–", "-").replace("—", "-")).strip().lower()


def validate(data: dict, domains: list[str]) -> list[str]:
    problems = []
    for i, it in enumerate(data.get("items", [])):
        host = urlparse(it.get("source_url", "")).hostname or ""
        if not any(host == d or host.endswith("." + d) for d in domains):
            problems.append(f"item {i} source off-domain: {host}")
        if it.get("category") not in CATEGORIES:
            problems.append(f"item {i} bad category")
        if it.get("kind") not in ("task", "info"):
            problems.append(f"item {i} bad kind")
        if it.get("due_date"):
            try:
                dt.date.fromisoformat(it["due_date"])
            except ValueError:
                problems.append(f"item {i} bad date")
        if not (it.get("evidence_quote") or "").strip():
            it["status"] = "unconfirmed"  # no quote, no confirmation
    if not data.get("items"):
        problems.append("no items")
    return problems


def extract(run: Path, only: str | None = None) -> None:
    colleges = {only: COLLEGES[only]} if only else COLLEGES
    ceiling = ONE_COLLEGE_CEILING if only else CEILING
    import anthropic
    client = anthropic.Anthropic()
    run.mkdir(parents=True, exist_ok=True)
    log = {"model": MODEL, "ceiling": ceiling, "calls": [], "colleges": {}}
    total = 0.0
    for key, (name, domains) in colleges.items():
        if total + ALLOWANCE > ceiling:
            log["colleges"][key] = f"skipped: ${total:.2f} + ${ALLOWANCE} allowance would exceed ${ceiling}"
            break
        tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 5, "allowed_domains": domains},
                 {"type": "web_fetch_20260209", "name": "web_fetch", "max_uses": 10, "allowed_domains": domains}]
        messages = [{"role": "user", "content": PROMPT.format(name=name, cats=CATEGORIES)}]
        spent = 0.0
        for _ in range(5):  # first turn + up to 4 pause_turn resumes
            with client.messages.stream(model=MODEL, max_tokens=64000, tools=tools, messages=messages) as s:
                msg = s.get_final_message()
            c = cost(msg.usage)
            spent += c
            total += c
            log["calls"].append({"college": key, "stop_reason": msg.stop_reason, "cost": round(c, 4), "request_id": getattr(msg, "_request_id", None) or msg.id,
                                 "usage": msg.usage.to_dict()})
            print(f"{key}: {msg.stop_reason} ${c:.3f} (running ${total:.2f})", flush=True)
            (run / f"{key}.call{len(log['calls'])}.json").write_text(msg.model_dump_json(indent=2))  # ponytail: save every paid response before anything else can crash
            (run / "run-log.json").write_text(json.dumps(log, indent=2, default=str))
            if msg.stop_reason != "pause_turn" or total > ceiling:
                break
            messages.append({"role": "assistant", "content": msg.content})
        text = "".join(b.text for b in msg.content if b.type == "text")
        (run / f"{key}.raw.md").write_text(text)
        if msg.stop_reason == "refusal":
            log["colleges"][key] = "stopped: refusal"
        elif msg.stop_reason == "pause_turn":
            log["colleges"][key] = "stopped: still paused after resume cap or ceiling"
        else:
            blocks = re.findall(r"```json\s*(.*?)```", text, re.S)
            try:
                data = json.loads(blocks[-1])
                problems = validate(data, domains)
            except (IndexError, json.JSONDecodeError) as e:
                data, problems = None, [f"unparseable JSON: {e}"]
            if data:
                (run / f"{key}.json").write_text(json.dumps(data, indent=2))
            log["colleges"][key] = {"cost": round(spent, 4), "items": len(data["items"]) if data else 0, "problems": problems}
        if total > ceiling:
            log["stopped"] = f"ceiling exceeded at ${total:.2f}"
            break
    log["total_cost"] = round(total, 4)
    (run / "run-log.json").write_text(json.dumps(log, indent=2, default=str))
    print(json.dumps({k: v for k, v in log.items() if k != "calls"}, indent=2))


def check(run: Path) -> None:
    rows, cache = ["| College | Item | Due | Status | Quote on page? | Source |", "|---|---|---|---|---|---|"], {}
    for key in COLLEGES:
        f = run / f"{key}.json"
        if not f.exists():
            rows.append(f"| {key} | (no extraction) | | | | |")
            continue
        for it in json.loads(f.read_text())["items"]:
            url = it["source_url"]
            if url not in cache:
                try:
                    cache[url] = page_text(url)
                except Exception as e:  # record, never retry
                    cache[url] = f"__ERR__ {type(e).__name__}"
            page = cache[url]
            quote = norm(it.get("evidence_quote") or "")
            squash = lambda t: re.sub(r"[\W_]+", "", t)  # ponytail: ignore spacing/punctuation/table pipes; words and digits must still match exactly
            found = ("fetch failed" if page.startswith("__ERR__") else "no quote given" if not quote
                     else "yes" if squash(quote) in squash(page) else "NO")
            rows.append(f"| {key} | {it['name']} | {it.get('due_date') or ''} | {it['status']} | {found} | {url} |")
    (run / "comparison.md").write_text("# Quote-vs-page comparison (automated; Griffin spot-checks ≥5)\n\n" + "\n".join(rows) + "\n")
    print("\n".join(rows))


# --- planner (local, deterministic) ---
def this_week(items: list[dict], done: set[str], today: dt.date) -> list[dict]:
    week_end = today + dt.timedelta(days=6 - today.weekday())
    out = []
    for it in items:
        if not it.get("due_date") or it["id"] in done:
            continue
        due = dt.date.fromisoformat(it["due_date"])
        start = due - dt.timedelta(days=LEAD_DAYS.get(it["category"], 7))
        if due >= today and start <= week_end:
            out.append({**it, "start": start.isoformat()})
    return sorted(out, key=lambda x: x["due_date"])


def selftest() -> None:
    items = [{"id": "a", "category": "essay", "due_date": "2027-01-15"},
             {"id": "b", "category": "application", "due_date": "2026-12-05"},
             {"id": "c", "category": "other", "due_date": "2026-11-01"}]
    assert [x["id"] for x in this_week(items, set(), TODAY)] == ["b"]
    assert this_week(items, {"b"}, TODAY) == []
    moved = [dict(items[0], due_date="2026-12-10")] + items[1:]  # deadline moved earlier pulls it in
    assert [x["id"] for x in this_week(moved, set(), TODAY)] == ["b", "a"]
    print("selftest ok")


MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december"
DATE_RE = r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s*\d{1,2}\b"


def change(run: Path) -> None:
    import anthropic
    items = []
    for key in COLLEGES:
        f = run / f"{key}.json"
        if f.exists():
            for i, it in enumerate(json.loads(f.read_text())["items"]):
                items.append({**it, "id": f"{key}-{i}", "college": key})
    target = original = span = None
    for it in sorted(items, key=lambda x: "deadline" not in x["name"].lower()):  # prefer real deadlines
        q = norm(it.get("evidence_quote") or "")
        if it["status"] != "confirmed" or not it.get("due_date") or not re.search(DATE_RE, q):
            continue
        try:
            page = page_text(it["source_url"])
        except Exception:
            continue
        # ponytail: quote matched with flexible spacing/punctuation, same rule as `check`
        m = re.search(r"[\W_]*".join(map(re.escape, re.findall(r"[^\W_]+", q))), page)
        if m:
            target, original, span = it, page, m
            break
    if not target:
        sys.exit("change test: no confirmed dated item whose quote is on a fetchable page")
    demo = TODAY + dt.timedelta(days=10)
    found = span.group(0)
    edited_q = re.sub(DATE_RE, demo.strftime("%B ").lower() + str(demo.day), found, count=1)
    edited = original[:span.start()] + edited_q + original[span.end():]
    resaved = page_text(target["source_url"])
    fp = lambda s: hashlib.sha256(s.encode()).hexdigest()
    result = {"item": target["name"], "url": target["source_url"], "fp_original": fp(original), "fp_resaved": fp(resaved),
              "fp_edited": fp(edited), "resave_matches": fp(original) == fp(resaved), "edit_detected": fp(original) != fp(edited),
              "demo_date": demo.isoformat()}
    (run / "change-original.txt").write_text(original)
    (run / "change-edited.txt").write_text(edited)
    schema = {"type": "object", "additionalProperties": False, "required": ["due_date", "evidence_quote"],
              "properties": {"due_date": {"type": ["string", "null"]}, "evidence_quote": {"type": "string"}}}
    msg = anthropic.Anthropic().messages.create(
        model=MODEL, max_tokens=4000, output_config={"format": {"type": "json_schema", "schema": schema}},
        messages=[{"role": "user", "content": f"Page text:\n\n{edited}\n\nOn this page, what is the date for: {target['name']}"
                   f" ({target.get('round') or 'n/a'})? Answer as YYYY-MM-DD (assume the current admission cycle, fall 2027 entry) with a verbatim quote."}])
    reread = json.loads(next(b.text for b in msg.content if b.type == "text"))
    result.update(reread=reread, reread_cost=round(cost(msg.usage), 4), reread_request_id=getattr(msg, "_request_id", None) or msg.id,
                  reread_correct=reread.get("due_date") == demo.isoformat())
    after = [dict(it, due_date=reread["due_date"]) if it["id"] == target["id"] else it for it in items]
    done = {items[0]["id"]} if items else set()  # made-up student: first item already done
    result["this_week_before"] = [f"{x['college']}: {x['name']} (due {x['due_date']})" for x in this_week(items, done, TODAY)]
    result["this_week_after"] = [f"{x['college']}: {x['name']} (due {x['due_date']})" for x in this_week(after, done, TODAY)]
    (run / "change-test.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "selftest":
        selftest()
    else:
        {"extract": extract, "check": check, "change": change}[cmd](Path(sys.argv[2]), *sys.argv[3:])
