// Draws the visual plan report from the checked structured data the server
// sends (see report.js on the server). Every chart is plain HTML and CSS.
// If a piece of data is missing, its part of the report is left out; it is
// never filled with a placeholder.
(function () {
  const LIB = window.HAC_LIBRARY;

  // Exercise drawings, keyed to match DRAWINGS in report-library.js. They
  // sit beside their own text, so screen readers skip them (aria-hidden).
  const EXERCISE_DRAWINGS = {
    sit_to_stand:
      '<svg width="96" height="96" viewBox="0 0 120 120" fill="none" stroke="#2F5D50" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M72 62V106M72 82H102V106"/><circle cx="80" cy="36" r="8"/><path d="M80 45L83 78L58 81L56 106M80 56L66 67"/><path d="M28 74V42M20 51L28 42L36 51" stroke="#9E4E23"/></svg>',
    heel_raise:
      '<svg width="96" height="96" viewBox="0 0 120 120" fill="none" stroke="#2F5D50" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M84 56H114M100 56V106M26 106H114"/><circle cx="60" cy="28" r="8"/><path d="M60 37V72L58 98L67 105M60 47L84 55"/><path d="M34 66V38M26 47L34 38L42 47" stroke="#9E4E23"/></svg>',
  };

  const GP_ICON =
    '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#9E4E23" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v3a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="12" r="2"/></svg>';

  const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
  const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six"];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function norm(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
  }
  function listJoin(items) {
    if (items.length <= 1) return items.join("");
    return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
  }
  function fmt(n) {
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  }
  function ageText(band) {
    const b = String(band || "");
    if (/^\d+-\d+$/.test(b)) return "Age " + b.replace("-", " to ");
    if (/^under/i.test(b)) return "Under " + b.replace(/^under\s*/i, "");
    return b ? "Age " + b : "";
  }
  function capital(s) {
    s = String(s || "");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function areaName(key, scores) {
    const s = scores.find((x) => x.area === key);
    if (s) return s.label;
    const names = { strength: "Strength", stamina: "Stamina", suppleness: "Suppleness", skill: "Skill and balance", sleep: "Sleep", company: "Company", food_and_drink: "Food and drink", memory: "Mind and memory" };
    return names[key] || null;
  }

  // ---- 1. Header ----
  function header(r, intake) {
    const where = [ageText(intake.ageBand), intake.location].filter(Boolean).join(", ");
    // The person's own words, so they are shown in quotation marks.
    const goals = r.goals.map((g) => "\u201C" + g.replace(/[.!]+$/, "") + "\u201D");
    let sub = where ? where + "." : "";
    if (goals.length) {
      sub += (sub ? " " : "") + "Built around " + (goals.length === 1 ? "your goal: " : "your " + COUNT_WORDS[goals.length] + " goals: ") + listJoin(goals) + ".";
    }
    const areas = r.changes.map((c) => (c.area !== "other" ? areaName(c.area, r.scores) : null));
    const useAreas = areas.every(Boolean) && new Set(areas).size === areas.length;
    const named = useAreas ? capital(listJoin(areas.map((a) => a.toLowerCase()))) : r.changes.map((c) => c.title).join("; ");
    const n = r.changes.length;
    return (
      '<div class="r-head">' +
        '<div class="r-head-main">' +
          '<div class="r-kicker">Healthy Ageing Companion</div>' +
          "<h2>Your plan" + (intake.name ? ", " + esc(intake.name) : "") + "</h2>" +
          (sub ? '<p class="r-head-sub">' + esc(sub) + "</p>" : "") +
        "</div>" +
        '<div class="r-head-panel">' +
          '<div class="small">Your ' + (n === 1 ? "change" : (COUNT_WORDS[n] || n) + " changes") + "</div>" +
          '<div class="big">' + esc(named) + "</div>" +
          (n > 1 ? '<div class="small">Start with one this week</div>' : "") +
        "</div>" +
      "</div>"
    );
  }

  // ---- 2. Where you stand today ----
  function scores(r) {
    if (!r.scores.length) return "";
    const rows = r.scores.map((s) => {
      const pri = s.score <= 2;
      return (
        '<div class="score-row' + (pri ? " priority" : "") + '">' +
          '<div class="score-name">' + esc(s.label) + "</div>" +
          '<div class="score-track" aria-hidden="true"><div class="score-fill" style="width:' + s.score * 20 + '%"></div></div>' +
          '<div class="score-value">' + s.score + '<span class="sr-only"> out of 5</span>' + (pri ? " · Priority" : "") + "</div>" +
        "</div>"
      );
    }).join("");
    return (
      '<section class="r-card" aria-labelledby="r-h-scores">' +
        '<h3 id="r-h-scores">Where you stand today</h3>' +
        '<p class="r-note">Scored from your answers, 1 to 5. A guide to where effort pays most. Not a medical test.' +
        (r.scores.length < 8 ? " Anything we didn't talk about is left out." : "") + "</p>" +
        '<div class="r-scores">' + rows + "</div>" +
      "</section>"
    );
  }

  // ---- 3. Your week against the targets ----
  // The comment lines are worked out here from the person's figure and the
  // target, so they never contain a number from anywhere else.
  function meters(r) {
    const w = r.week || {};
    const parts = [];
    function meter(name, value, target, unit, comment) {
      const below = value < target;
      const pct = Math.max(0, Math.min(100, (value / target) * 100));
      return (
        '<div class="meter' + (below ? " below" : "") + '">' +
          '<div class="meter-name">' + esc(name) + "</div>" +
          '<div class="meter-value">' + fmt(value) + " <span>" + esc(unit) + "</span></div>" +
          '<div class="meter-track" aria-hidden="true">' + (pct > 0 ? '<div class="meter-fill" style="width:' + pct.toFixed(0) + '%"></div>' : "") + "</div>" +
          '<div class="meter-comment">' + esc(comment) + "</div>" +
        "</div>"
      );
    }
    const a = w.activity_minutes_per_week;
    if (a) {
      const gap = a.target - a.value;
      parts.push(meter("Brisk walking and similar", a.value, a.target, "of " + a.target + " min a week",
        gap <= 0 ? "You meet the UK guideline. Keep it going."
          : gap > a.target / 2 ? "Every extra minute counts towards the UK guideline."
          : fmt(gap) + " more minutes a week reaches the UK guideline."));
    }
    const s = w.strength_days_per_week;
    if (s) {
      const gap = s.target - s.value;
      parts.push(meter("Strength sessions", s.value, s.target, "of " + s.target + " a week",
        gap > 0 ? (s.value === 0 ? capital(COUNT_WORDS[s.target]) + " short sessions a week meets the UK guideline." : fmt(gap) + " more " + (gap === 1 ? "session" : "sessions") + " a week meets the UK guideline.") : "You meet the UK guideline. Keep it going."));
    }
    const sl = w.sleep_hours_per_night;
    if (sl) {
      parts.push(meter("Sleep a night", sl.value, sl.target, "of " + sl.target + " hours",
        sl.value >= sl.target && sl.value <= 9 ? "Within the 7 to 9 hours most adults need." : "Most adults need 7 to 9 hours."));
    }
    if (!parts.length) return "";
    return (
      '<section class="r-card" aria-labelledby="r-h-week">' +
        '<h3 id="r-h-week">Your week against the targets</h3>' +
        '<div class="r-meters">' + parts.join("") + "</div>" +
      "</section>"
    );
  }

  // ---- 4. The changes ----
  function changeCard(c, i) {
    const stat = c.stat
      ? '<div class="r-stat"><div class="r-stat-value">' + esc(c.stat.value) + '</div><div class="r-stat-label">' + esc(c.stat.label) + "</div></div>"
      : "";
    const drawings = c.drawings
      .filter((k) => EXERCISE_DRAWINGS[k] && LIB.DRAWINGS[k])
      .map((k) =>
        '<div class="r-drawing">' + EXERCISE_DRAWINGS[k] +
          '<div><div class="r-drawing-name">' + esc(LIB.DRAWINGS[k][0]) + '</div><div class="r-drawing-how">' + esc(LIB.DRAWINGS[k][1]) + "</div></div>" +
        "</div>")
      .join("");
    return (
      '<section class="r-card r-change" aria-labelledby="r-h-c' + i + '">' +
        '<h3 id="r-h-c' + i + '">' + (i + 1) + ". " + esc(c.title) + "</h3>" +
        (stat || c.reason ? '<div class="r-change-top">' + stat + (c.reason ? '<p class="r-reason">' + esc(c.reason) + "</p>" : "") + "</div>" : "") +
        (c.today ? '<div class="r-today-label">Today</div><p class="r-today">' + esc(c.today) + "</p>" : "") +
        (drawings ? '<div class="r-drawings">' + drawings + "</div>" : "") +
      "</section>"
    );
  }

  // ---- 5. Your first week ----
  function planner(r) {
    const rows = r.changes.filter((c) => c.planner && c.planner.days.length).map((c) => {
      const on = DAY_KEYS.map((d) => c.planner.days.includes(d));
      const names = DAY_NAMES.filter((_, i) => on[i]);
      return (
        '<div class="plan-row">' +
          '<div class="plan-label">' + esc(c.planner.label) + '<span class="sr-only">: ' + esc(listJoin(names)) + "</span></div>" +
          '<div class="days" aria-hidden="true">' + DAY_LETTERS.map((l, i) => '<div class="day' + (on[i] ? " on" : "") + '">' + l + "</div>").join("") + "</div>" +
        "</div>"
      );
    });
    if (!rows.length) return "";
    return (
      '<section class="r-card" aria-labelledby="r-h-plan">' +
        '<h3 id="r-h-plan">Your first week</h3>' +
        '<p class="r-note">A filled circle marks a day to do it. Print this and tick each one off.</p>' +
        '<div class="r-planner">' + rows.join("") + "</div>" +
      "</section>"
    );
  }

  // ---- 6. Activities worth trying ----
  function activities(r, intake, imageBase) {
    if (!r.activities.length) return "";
    const cards = r.activities.map((a) => {
      const pic = a.image_key && LIB.IMAGES[a.image_key];
      return (
        '<div class="r-activity">' +
          (pic ? '<img src="' + esc(imageBase + pic[0]) + '" alt="' + esc(pic[1]) + '" loading="lazy" width="960" height="720">' : "") +
          '<div class="r-activity-title">' + esc(a.title) + "</div>" +
          (a.why ? '<p class="r-activity-why">' + esc(a.why) + "</p>" : "") +
        "</div>"
      );
    }).join("");
    return (
      '<section class="r-card" aria-labelledby="r-h-act">' +
        '<h3 id="r-h-act">Activities worth trying' + (intake.location ? " near " + esc(intake.location) : "") + "</h3>" +
        '<div class="r-activities">' + cards + "</div>" +
      "</section>"
    );
  }

  // ---- 7. Places near you: the plan's own section, links and all ----
  // The GP line usually follows this section without a heading of its own;
  // it is taken out here because it has its own panel below.
  function placesSection(planMarkdown, gpNote, renderMarkdown) {
    const m = planMarkdown.match(/#{2,3}\s*Places near you[^\n]*\n([\s\S]*?)(?=\n#{1,3}\s|$)/i);
    if (!m) return "";
    let md = m[1];
    if (typeof marked !== "undefined" && marked.lexer) {
      const g = norm(gpNote);
      const tokens = marked.lexer(md);
      md = tokens
        .filter((t) => {
          const raw = norm(t.raw);
          if (!raw) return true;
          if (g && (g.includes(raw) || raw.includes(g.slice(0, 60)))) return false;
          return !/worth raising with your gp|one thing for your gp|^\s*gp\b/i.test(t.raw);
        })
        .map((t) => t.raw)
        .join("");
    }
    if (!md.trim()) return "";
    const holder = document.createElement("div");
    holder.innerHTML = renderMarkdown(md);
    holder.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
    return (
      '<section class="r-card" aria-labelledby="r-h-places">' +
        '<h3 id="r-h-places">Places near you</h3>' +
        '<div class="r-places">' + holder.innerHTML + "</div>" +
      "</section>"
    );
  }

  // ---- 8. GP ----
  function gp(r) {
    if (!r.gp_note) return "";
    // The panel already says "One thing for your GP", so a lead-in such as
    // "Worth raising with your GP:" is left off here. The words after it
    // are shown exactly as the plan has them.
    const text = capital(String(r.gp_note).replace(/^\s*(worth raising with your gp|one thing for your gp)\s*[:,.-]\s*/i, ""));
    return (
      '<section class="r-gp" aria-labelledby="r-h-gp">' + GP_ICON +
        '<div><h3 id="r-h-gp">One thing for your GP</h3><p class="r-gp-text">' + esc(text) + "</p></div>" +
      "</section>"
    );
  }

  // Builds the whole report. Returns an HTML string.
  //   report: the checked data from the server
  //   planMarkdown: the plan text (kept in full under "Your plan as text")
  //   intake: { name, ageBand, location } from the start form
  //   opts.imageBase: where pictures live ("/images/" on the site)
  //   opts.tools: true to include the Listen / Print buttons
  function build(report, planMarkdown, intake, opts) {
    opts = opts || {};
    const render = opts.renderMarkdown;
    const textHolder = document.createElement("div");
    textHolder.innerHTML = render(planMarkdown);
    textHolder.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
    return (
      '<article class="report" aria-label="Your plan">' +
        (opts.tools
          ? '<div class="report-tools">' +
              (opts.canSpeak ? '<button type="button" class="r-listen">\u{1F50A} Listen to my plan</button>' : "") +
              '<button type="button" class="r-print">Print my plan</button>' +
            "</div>"
          : "") +
        header(report, intake) +
        scores(report) +
        meters(report) +
        report.changes.map(changeCard).join("") +
        planner(report) +
        activities(report, intake, opts.imageBase || "/images/") +
        placesSection(planMarkdown, report.gp_note, render) +
        gp(report) +
        '<p class="r-foot">General guidance from Sir Muir Gray\'s healthy ageing work. Not medical advice.</p>' +
        '<details class="r-text"><summary>Your plan as text</summary><div class="r-text-body">' + textHolder.innerHTML + "</div></details>" +
      "</article>"
    );
  }

  window.HACReport = { build };
})();
