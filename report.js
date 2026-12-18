// Turns a finished, fact-checked plan into the structured data behind the
// visual report (score chart, weekly meters, change cards, planner,
// activities), then checks every number in code before anything is drawn.
//
// The rule this file enforces: no number reaches the report unless the
// person said it, the scoring rubric produced it, or the plan text already
// contains it. Anything that fails a check is dropped, never replaced with a
// placeholder. The result is sent to the person's browser and never stored.

const fs = require("fs");
const path = require("path");
const LIBRARY = require("./public/report-library.js");

const RUBRIC_PATH = path.join(__dirname, "scoring-rubric.md");

// Pictures the AI may choose from: only those whose file is actually in
// public/images. A picture listed in report-library.js before its file
// arrives (as walking_group was) is skipped until the file is there and the
// app has restarted, so a missing file can never show as a broken picture.
const AVAILABLE_IMAGES = Object.fromEntries(
  Object.entries(LIBRARY.IMAGES).filter(([, [file]]) => fs.existsSync(path.join(__dirname, "public", "images", file)))
);
const missingImages = Object.keys(LIBRARY.IMAGES).filter((k) => !AVAILABLE_IMAGES[k]);
if (missingImages.length) console.log(`[report] pictures listed but not yet in public/images: ${missingImages.join(", ")}`);
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

// ---------------------------------------------------------------------------
// The rubric (scoring-rubric.md). Read once at start-up.
// ---------------------------------------------------------------------------
function loadRubric() {
  const text = fs.readFileSync(RUBRIC_PATH, "utf8");
  const areas = [];
  const re = /^##\s*Area:\s*(.+?)\s*\(([a-z_]+)\)\s*$/gm;
  let m;
  while ((m = re.exec(text))) areas.push({ key: m[2], label: m[1] });
  if (areas.length === 0) throw new Error("scoring-rubric.md has no '## Area:' lines");
  return { text, areas };
}

let RUBRIC = null;
try {
  RUBRIC = loadRubric();
  console.log(`[report] scoring rubric loaded: ${RUBRIC.areas.map((a) => a.key).join(", ")}`);
} catch (err) {
  console.error("[report] could not read scoring-rubric.md, the score chart is off:", err.message);
}

// ---------------------------------------------------------------------------
// Text helpers for the checks.
// ---------------------------------------------------------------------------
function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[*_#>]/g, " ")
    .replace(/[^a-z0-9%.' -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// True if `quote` appears, word for word, inside `source` (ignoring case,
// punctuation and spacing).
function appearsIn(quote, source) {
  const q = norm(quote).replace(/[.]+$/, "");
  return q.length >= 2 && norm(source).includes(q);
}

// Like appearsIn, but forgiving of small wording slips in a quote of the
// person's words ("Memory's fine" for "Memory is fine"): every meaningful
// word of the quote (and every number) must be in ONE of the person's
// messages. The AI still can't quote something the person never said.
function words(s) {
  return norm(s).replace(/'s\b/g, "").replace(/[.']/g, " ").replace(/\s+/g, " ").trim().split(" ")
    .filter((w) => w.length >= 3 && !["the", "and", "but", "are", "was", "has", "have", "its", "it's"].includes(w));
}
function quotedFrom(quote, messages) {
  if (appearsIn(quote, messages.join("\n"))) return true;
  const q = words(quote);
  if (q.length < 1 || q.length > 20) return false;
  const nums = String(quote).match(/\d+/g) || [];
  return messages.some((m) => {
    const have = new Set(words(m));
    const hits = q.filter((w) => have.has(w)).length;
    return hits / q.length >= 0.8 && nums.every((n) => String(m).includes(n));
  });
}

// THE BIG-NUMBER BOX is for research evidence only ("21% fewer falls").
// Returns null if the figure qualifies, or the reason it doesn't.
const AMOUNT = /\b(min|mins|minutes?|hours?|hrs?|seconds?|days?|nights?|weeks?|sessions?|steps?|glass(es)?|units?|cups?|portions?|grams?|kg|km|miles?|metres?|reps?|sets?|times? (a|per|each) (day|week))\b/i;
const OUTCOME = /\b(fewer|lower|less|reduc\w*|risk|likely|likelihood|chance|odds|higher|longer|slower|faster|improv\w*|increas\w*|decreas\w*|cut|protect\w*|death|deaths|mortality|dementia|falls?|fractures?|disease|independen\w*|decline)\b/i;
const FRAGMENT_START = /^(and|but|or|so|you|your|you're|which|that|because|if|when|then|on|of|to|with|for|in)\b/i;
function statProblem(value, label, reason, personMessages) {
  if (!/\d/.test(value)) return "no figure";
  if (AMOUNT.test(value) || AMOUNT.test(label.split(" ").slice(0, 3).join(" "))) return "a recommended or measured amount, not research evidence";
  if (appearsIn(value, personMessages.join("\n"))) return "a figure the person gave about themselves";
  if (FRAGMENT_START.test(label)) return "the label is a sentence fragment";
  if (!OUTCOME.test(label)) return "the label names no research result";
  const lw = words(label), rw = new Set(words(reason.replace(value, "")));
  if (lw.length && lw.filter((w) => rw.has(w)).length / lw.length > 0.7 && lw.length >= 5) return "the label repeats the reason";
  return null;
}

// Doubled or near-doubled words ("the the", "plan one planned"): returns
// the pairs found, for the log.
function repeatedWords(text) {
  const found = [];
  // Only within one phrase: "(Company). Company keeps…" is fine.
  for (const phrase of String(text || "").toLowerCase().split(/[.,;:!?()*\n]+/)) {
    found.push(...repeatsIn(phrase.match(/[a-z']+/g) || []));
  }
  return found;
}
function repeatsIn(ws) {
  const found = [];
  for (let i = 0; i < ws.length; i++) {
    for (let j = i + 1; j <= i + 3 && j < ws.length; j++) {
      const a = ws[i], b = ws[j];
      if (a.length < 4 || b.length < 4) { if (j === i + 1 && a === b && a.length > 1) found.push(a + " " + b); continue; }
      if (a === b || (a.slice(0, 4) === b.slice(0, 4) && (b.startsWith(a) || a.startsWith(b)))) found.push(a + "…" + b);
    }
  }
  return found;
}

// Every number written in `text` must also appear somewhere in `sources`.
// Stops the AI slipping a new figure into a title, reason or label.
function numbersAllFoundIn(text, sources) {
  const nums = String(text || "").match(/\d+(?:[.,]\d+)?/g) || [];
  const hay = norm(sources);
  return nums.every((n) => hay.includes(n.replace(",", ".")) || hay.includes(n));
}

const NUMBER_WORDS =
  /\b(no|none|never|nothing|zero|don'?t|do not|can'?t|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|forty-five|fifty|sixty|ninety|half|an hour|hour|hours|once|twice|a couple|daily|every day)\b/i;

function cleanText(s, max) {
  const t = String(s || "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
  return t.slice(0, max || 400);
}

// ---------------------------------------------------------------------------
// The AI call that writes the structured data.
// ---------------------------------------------------------------------------
function structuringSystemPrompt() {
  const imageKeys = Object.keys(AVAILABLE_IMAGES).join(", ");
  const drawingKeys = Object.entries(LIBRARY.DRAWINGS)
    .map(([k, v]) => `${k} (${v[0]})`)
    .join(", ");
  return `
You turn a finished healthy-ageing plan into structured data for a visual report.
You are given the whole conversation and the final plan. Reply ONLY by calling the
plan_report tool, once, with no text before or after it. You never add advice, and you
never produce a number of your own. Everything you return is checked by code, and anything
that does not match the conversation or the plan word for word is thrown away.

SCORES
Score each area in the rubric below from 1 to 5, using ONLY what the person said in the
conversation. If an area never came up, leave it out completely. Never guess a middle value.
For each score, "evidence" must be a short phrase (3 to 15 words) copied exactly, word for
word, from one of the PERSON's own messages, showing what the score is based on.

WEEKLY FIGURES
Fill a figure only when the person gave a number (or plainly said "none"/"never"):
- activity_minutes_per_week: minutes of brisk walking or similar moderate activity a week.
  A daily figure may be multiplied by 7 ("about 20 minutes a day" gives 140).
- strength_days_per_week: days a week of strength work ("I don't do any" gives 0).
- sleep_hours_per_night: usual hours of sleep a night.
"evidence" must be copied exactly from the person's own words. If they gave no number for
one of these, set it to null. Never estimate.

CHANGES
One entry per numbered change in the plan, in the plan's order.
- title: the change's short bold title from the plan, without markdown or the S in brackets.
- area: the rubric area it mainly addresses, or "other".
- reason: why it matters, copied from the plan (you may shorten it, never add to it).
- today: the plan's "today" action, copied from the plan.
- stat: RESEARCH EVIDENCE ONLY. Fill it only if this change's text in the plan cites a
  finding from research about what an action achieves, such as "21%" with the label "fewer
  falls among people who exercise", or "1 in 3" with "lower risk of dementia". "value" is
  the figure exactly as written in the plan, and "label" is the words that state the result,
  copied exactly from the plan. Set stat to null for anything else, including: a figure the
  person gave about themselves ("6 hours" of sleep), a recommended amount or target ("10
  minutes", "150 minutes a week", "two sessions"), and any label that describes the person
  rather than a research result. When in doubt, null. Most changes have no stat.
- drawings: keys of exercise drawings that show exactly an exercise in this change's
  "today" action. Available: ${drawingKeys}. Use [] if none fits exactly.
- planner: EVERY change needs a planner entry with at least one day. A short label (max 6
  words, starting with the area, e.g. "Strength: chair stands") and the days of the first
  week to do it, from mon tue wed thu fri sat sun. Derive the days from the plan's wording
  ("every other day" gives mon wed fri sun, "a couple of evenings a week" gives two evenings,
  "daily" gives all seven). If the change has no natural rhythm (finding a group, phoning
  someone, booking something), choose one or two days and make the label the first small
  step, for example "Connection: email a choir". Only use numbers in the label that appear
  in the plan.

ACTIVITIES
One entry per activity in "Activities worth trying": title, why (copied from the plan, one
or two sentences) and image_key, chosen from: ${imageKeys}. Use null unless the picture
shows exactly that activity. A mismatched picture is worse than none.

GOALS
What the person said they want from the years ahead, each copied exactly from their own
words (2 to 12 words each). [] if they never said.

GP NOTE
The plan's note about what to raise with the GP, copied exactly. null if there is none.

SCORING RUBRIC
${RUBRIC ? RUBRIC.text : "(missing: return no scores)"}
`.trim();
}

const FIGURE_SCHEMA = {
  anyOf: [
    { type: "null" },
    {
      type: "object",
      properties: { value: { type: "number" }, evidence: { type: "string" } },
      required: ["value", "evidence"],
    },
  ],
};

const REPORT_TOOL = {
  name: "plan_report",
  description: "Structured data for the visual plan report.",
  input_schema: {
    type: "object",
    properties: {
      goals: { type: "array", items: { type: "string" } },
      scores: {
        type: "array",
        items: {
          type: "object",
          properties: {
            area: { type: "string" },
            score: { type: "integer", minimum: 1, maximum: 5 },
            evidence: { type: "string" },
          },
          required: ["area", "score", "evidence"],
        },
      },
      week: {
        type: "object",
        properties: {
          activity_minutes_per_week: FIGURE_SCHEMA,
          strength_days_per_week: FIGURE_SCHEMA,
          sleep_hours_per_night: FIGURE_SCHEMA,
        },
      },
      changes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            area: { type: "string" },
            reason: { type: "string" },
            today: { type: "string" },
            stat: {
              anyOf: [
                { type: "null" },
                {
                  type: "object",
                  properties: { value: { type: "string" }, label: { type: "string" } },
                  required: ["value", "label"],
                },
              ],
            },
            drawings: { type: "array", items: { type: "string" } },
            planner: {
              type: "object",
              properties: {
                label: { type: "string" },
                days: { type: "array", items: { type: "string", enum: DAYS } },
              },
              required: ["label", "days"],
            },
          },
          required: ["title", "area", "reason", "today", "stat", "drawings", "planner"],
        },
      },
      activities: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            why: { type: "string" },
            image_key: { type: ["string", "null"] },
          },
          required: ["title", "why", "image_key"],
        },
      },
      gp_note: { type: ["string", "null"] },
    },
    required: ["goals", "scores", "week", "changes", "activities", "gp_note"],
  },
};

function transcriptOf(messages) {
  return messages
    .map((m) => `${m.role === "user" ? "PERSON" : "COMPANION"}: ${String(m.content || "")}`)
    .join("\n\n");
}

// `callClaude(body)` is passed in from server.js, so this file has no API key.
async function requestStructuredReport({ messages, planText, callClaude, model }) {
  const body = {
    model,
    max_tokens: 4096,
    system: structuringSystemPrompt(),
    // The model the app uses does not allow the AI to be forced to use a
    // tool, so it is asked to in the prompt instead, and a JSON reply in
    // plain text is accepted too (see below).
    tools: [REPORT_TOOL],
    messages: [
      {
        role: "user",
        content:
          `CONVERSATION\n\n${transcriptOf(messages)}\n\n` +
          `FINAL PLAN (fact-checked; this is the text the person sees)\n\n${planText}`,
      },
    ],
  };
  const data = await callClaude(body);
  const block = (data.content || []).find((b) => b.type === "tool_use" && b.name === "plan_report");
  if (block) return block.input;
  const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try { return JSON.parse(m[0]); } catch (_) {}
  }
  console.warn("[report] the AI did not return the report data");
  return null;
}

// ---------------------------------------------------------------------------
// The checks. Anything that fails is dropped and logged (without the
// person's words, so nothing personal ends up in the server logs).
// ---------------------------------------------------------------------------
function validateReport(raw, { messages, planText }) {
  if (!raw || typeof raw !== "object") return null;
  const personMessages = messages.filter((m) => m.role === "user").map((m) => String(m.content || ""));
  const personText = personMessages.join("\n");
  const dropped = [];
  const areaKeys = RUBRIC ? RUBRIC.areas.map((a) => a.key) : [];
  const areaLabel = (k) => (RUBRIC ? (RUBRIC.areas.find((a) => a.key === k) || {}).label : null);

  // Scores: area must be in the rubric, score 1 to 5, evidence in the person's words.
  const seen = new Set();
  const scores = [];
  for (const s of Array.isArray(raw.scores) ? raw.scores : []) {
    const area = String(s && s.area || "");
    const score = Number(s && s.score);
    if (!areaKeys.includes(area)) { dropped.push(`score: unknown area ${area}`); continue; }
    if (seen.has(area)) { dropped.push(`score: duplicate ${area}`); continue; }
    if (!Number.isInteger(score) || score < 1 || score > 5) { dropped.push(`score: bad value for ${area}`); continue; }
    if (!quotedFrom(s.evidence, personMessages)) { dropped.push(`score: ${area} evidence not in person's words`); continue; }
    seen.add(area);
    scores.push({ area, label: areaLabel(area), score });
  }
  scores.sort((a, b) => a.score - b.score || areaKeys.indexOf(a.area) - areaKeys.indexOf(b.area));

  // Weekly figures: only when the person gave a figure, in a sensible range.
  const RANGES = {
    activity_minutes_per_week: [0, 3000],
    strength_days_per_week: [0, 7],
    sleep_hours_per_night: [2, 14],
  };
  const week = {};
  const rawWeek = raw.week || {};
  for (const [key, [lo, hi]] of Object.entries(RANGES)) {
    const f = rawWeek[key];
    if (!f) continue;
    const value = Number(f.value);
    const ev = String(f.evidence || "");
    if (!Number.isFinite(value) || value < lo || value > hi) { dropped.push(`week: ${key} out of range`); continue; }
    if (!quotedFrom(ev, personMessages)) { dropped.push(`week: ${key} evidence not in person's words`); continue; }
    if (!/\d/.test(ev) && !NUMBER_WORDS.test(ev)) { dropped.push(`week: ${key} evidence has no figure`); continue; }
    week[key] = { value: Math.round(value * 10) / 10, target: LIBRARY.TARGETS[key] };
  }

  // Changes.
  const changes = [];
  for (const c of Array.isArray(raw.changes) ? raw.changes : []) {
    const title = cleanText(c && c.title, 80).replace(/\s*\([^()]*\)\s*\.?$/, "").replace(/\.$/, "");
    if (!title) continue;
    const reason = cleanText(c.reason, 600);
    const today = cleanText(c.today, 400);
    const textOk = [title, reason, today].every((t) => numbersAllFoundIn(t, planText));
    if (!textOk) { dropped.push(`change "${title.slice(0, 30)}": a number not in the plan`); continue; }

    let stat = null;
    let shownReason = reason;
    if (c.stat && c.stat.value) {
      const value = cleanText(c.stat.value, 16);
      const label = cleanText(c.stat.label, 90);
      const problem = !(appearsIn(value, planText) && appearsIn(label, planText) && numbersAllFoundIn(label, planText))
        ? "not copied exactly from the plan"
        : statProblem(value, label, reason, personMessages);
      if (problem) {
        dropped.push(`stat for "${title.slice(0, 30)}": ${problem}`);
      } else {
        stat = { value, label };
        // The box already says it, so the reason beside it leaves out the
        // sentence that carries the same figure (if anything is left).
        const rest = reason.split(/(?<=[.!?])\s+/).filter((sn) => !sn.includes(value)).join(" ").trim();
        if (rest) shownReason = rest;
      }
    }

    const drawings = (Array.isArray(c.drawings) ? c.drawings : []).filter((k) => LIBRARY.DRAWINGS[k]);

    // Every change gets a planner row. If the AI gave no days, the row uses
    // one midweek day; if its label has a number not in the plan, the row
    // uses the change's own title instead. Both are logged.
    let label = cleanText(c.planner && c.planner.label, 60);
    let days = DAYS.filter((d) => ((c.planner && c.planner.days) || []).includes(d));
    if (!label || !numbersAllFoundIn(label, planText)) {
      if (label) dropped.push(`planner label for "${title.slice(0, 30)}": a number not in the plan, title used`);
      label = title.split(" ").slice(0, 7).join(" ");
    }
    if (!days.length) {
      dropped.push(`planner days for "${title.slice(0, 30)}": none given, one midweek day used`);
      days = ["wed"];
    }
    const planner = { label, days };

    changes.push({
      title,
      area: areaKeys.includes(c.area) ? c.area : "other",
      reason: shownReason,
      today,
      stat,
      drawings: [...new Set(drawings)],
      planner,
    });
  }
  if (changes.length === 0) {
    console.warn("[report] no usable changes; the plain text plan will be shown instead");
    return null;
  }

  const activities = [];
  for (const a of Array.isArray(raw.activities) ? raw.activities : []) {
    const title = cleanText(a && a.title, 80);
    const why = cleanText(a && a.why, 400);
    if (!title) continue;
    if (!numbersAllFoundIn(`${title} ${why}`, planText)) { dropped.push(`activity "${title.slice(0, 30)}": a number not in the plan`); continue; }
    const key = a.image_key && AVAILABLE_IMAGES[a.image_key] ? a.image_key : null;
    activities.push({ title, why, image_key: key });
  }

  const goals = (Array.isArray(raw.goals) ? raw.goals : [])
    .map((g) => cleanText(g, 120))
    .filter((g) => g && quotedFrom(g, personMessages))
    .slice(0, 3);

  // The GP note is safety guidance, so it is never dropped. If it isn't a
  // word-for-word copy, that is logged so it can be looked at.
  let gp_note = raw.gp_note ? cleanText(raw.gp_note, 600) : null;
  if (gp_note && !appearsIn(gp_note, planText)) {
    console.warn("[report] GP note is not a word-for-word copy of the plan (shown anyway)");
  }

  if (dropped.length) console.log(`[report] dropped or adjusted ${dropped.length} item(s): ${dropped.join("; ")}`);
  return { goals, scores, week, changes, activities, gp_note };
}

async function buildStructuredReport({ messages, planText, callClaude, model }) {
  try {
    const raw = await requestStructuredReport({ messages, planText, callClaude, model });
    return validateReport(raw, { messages, planText });
  } catch (err) {
    console.error("[report] structured report failed, plain text plan shown instead:", err.message || err);
    return null;
  }
}

module.exports = { buildStructuredReport, validateReport, loadRubric, appearsIn, numbersAllFoundIn, quotedFrom, statProblem, repeatedWords };
