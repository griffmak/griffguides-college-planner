# GriffGuides Build 34: college application dashboard (prototype)

A prototype for a centralized college application dashboard for first-generation students. It is **in progress, not finished, and not released.** The prototype screens have not been judged by a real student. Follow the build at griffguidesai.com/projects/college-planner.

## The idea
AI does one job, and ordinary code checks its work.

1. Every deadline or requirement starts on the school's own web page.
2. One AI step reads the page and returns each item with its date and a quote from the page.
3. Plain code checks that the page is on the school's own domain and that the quote is really on the page. If there is no quote, the item says "check with the school". The dashboard does not guess.

## What is in this repo
- `feasibility/feasibility.py`: the AI step and the plain-code checks. `selftest` is free. `extract` and `change` call the Anthropic API and cost money (set `ANTHROPIC_API_KEY`; there are spending ceilings in the script).
- `value-gate/`: the prototype screens (plain HTML and JavaScript, no build step). `catalog/` is the pre-filled college catalog version.
- Not here: the sign-in, scheduled rechecks, operator alerts and weekly list. Those are designed but not built.

## Run it
Needs Python 3.10 or newer.

```
python3 feasibility/feasibility.py selftest          # free
cd value-gate && python3 -m http.server 8735 --bind 127.0.0.1
# open http://127.0.0.1:8735/ and http://127.0.0.1:8735/catalog/
```

## Data caveats
- The screens use made-up students. No real student data is included.
- School deadlines and quotes were read from public school pages and the Common App 2026-27 requirements grid on the dates noted in the data files. They go stale. Always check the school's own site before relying on a date.
- This is a learning prototype, not advice.

## License
MIT (see LICENSE). Data sources and removal requests: see NOTICE.md.
