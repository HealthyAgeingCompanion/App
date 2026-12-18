// The Healthy Ageing Companion — proof of concept
//
// Plain Node/Express server. Serves the chat page, proxies chat turns to
// the Claude API server-side (so the tester never needs an API key or a
// Claude account), and runs the optional fortnightly reminder series:
// storing an email address and that person's top recommendations when
// someone opts in, then sending up to three reminder emails, a fortnight
// apart, each naming one of them, until the series ends or they unsubscribe.
//
// Run locally:
//   npm install
//   ANTHROPIC_API_KEY=sk-ant-... npm start
// (the follow-up feature also needs DATABASE_URL, RESEND_API_KEY,
//  FOLLOWUP_FROM_EMAIL, APP_BASE_URL and CRON_SECRET — see README.md.
//  Without them, the app still runs; only the follow-up opt-in is disabled.)

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");
const { Resend } = require("resend");
const { buildStructuredReport, repeatedWords } = require("./report");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const APP_NAME = "The Healthy Ageing Companion";
// Only changed for testing, to point the app at a stand-in AI service.
const ANTHROPIC_BASE_URL = (process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");

// ---------------------------------------------------------------------------
// Follow-up storage (Postgres) and email (Resend) — both optional. If either
// is missing, the app runs fine; only the "send me fortnightly reminders"
// opt-in is disabled, with a clear error to anyone who tries it.
// ---------------------------------------------------------------------------
const DATABASE_URL = process.env.DATABASE_URL;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FOLLOWUP_FROM_EMAIL = process.env.FOLLOWUP_FROM_EMAIL || "onboarding@resend.dev";
const APP_BASE_URL = process.env.APP_BASE_URL || "";
const CRON_SECRET = process.env.CRON_SECRET;
// The gap between each reminder email in the series (also used for the first
// one, counted from the moment someone opts in).
const FOLLOWUP_DELAY_DAYS = Number(process.env.FOLLOWUP_DELAY_DAYS || 14);
// However many recommendations a report hands over, never send more than
// this many reminder emails for one person. The real number used for any
// given person is whichever is smaller: this cap, or how many recommendations
// their own report actually had.
const MAX_FOLLOWUP_EMAILS = 3;

const followupsEnabled = Boolean(DATABASE_URL && RESEND_API_KEY && APP_BASE_URL && CRON_SECRET);

const pool = DATABASE_URL
  ? new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } })
  : null;

const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;

async function ensureFollowupsTable() {
  if (!pool) return;
  // CREATE TABLE IF NOT EXISTS only matters for a brand-new database — the
  // live one on Render already has this table from before the fortnightly
  // series existed, so the ALTER statements below are what actually bring
  // an already-deployed table up to date. Each is safe to run every time
  // the app starts, since IF NOT EXISTS makes a repeat run a no-op.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS followups (
      id TEXT PRIMARY KEY,
      token TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      age_band TEXT,
      location TEXT,
      committed_action TEXT,
      plan_text TEXT,
      recommendations JSONB,
      next_email_number SMALLINT NOT NULL DEFAULT 1,
      next_send_at TIMESTAMPTZ,
      unsubscribed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sent_at TIMESTAMPTZ
    );
  `);
  await pool.query(`ALTER TABLE followups ADD COLUMN IF NOT EXISTS recommendations JSONB;`);
  await pool.query(`ALTER TABLE followups ADD COLUMN IF NOT EXISTS next_email_number SMALLINT NOT NULL DEFAULT 1;`);
  await pool.query(`ALTER TABLE followups ADD COLUMN IF NOT EXISTS next_send_at TIMESTAMPTZ;`);
  await pool.query(`ALTER TABLE followups ADD COLUMN IF NOT EXISTS unsubscribed_at TIMESTAMPTZ;`);

  // The live table still carries columns from the original one-email design
  // (for example send_at) that were created as NOT NULL. The sign-up code no
  // longer fills them, so every opt-in was rejected by the database. Relax
  // NOT NULL on any column the sign-up doesn't supply and that has no
  // default. Safe to run on every start: a clean table has nothing to relax.
  const { rows: strictCols } = await pool.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'followups'
      AND is_nullable = 'NO' AND column_default IS NULL
      AND column_name NOT IN ('id', 'token', 'name', 'email')
  `);
  for (const { column_name } of strictCols) {
    const safeName = '"' + String(column_name).replace(/"/g, '""') + '"';
    await pool.query(`ALTER TABLE followups ALTER COLUMN ${safeName} DROP NOT NULL;`);
    console.log(`[followups] relaxed NOT NULL on legacy column ${column_name}`);
  }
}

// ---------------------------------------------------------------------------
// REAL LIBRARY LOOKUP (Pinecone Assistant)
//
// Sir Muir Gray's actual document library (1,600+ files) now lives in a
// Pinecone Assistant. Instead of baking a small hand-picked sample into this
// file, every turn asks that assistant for the passages most relevant to
// what the tester just said, and those passages become the knowledge base
// for that one reply. If Pinecone can't be reached for any reason, we fall
// back to the old small sample below rather than letting the request fail —
// a degraded reply is better than no reply.
// ---------------------------------------------------------------------------
const PINECONE_API_KEY = process.env.PINECONE_API_KEY;
const PINECONE_ASSISTANT_NAME = process.env.PINECONE_ASSISTANT_NAME || "healthy-ageing-companion";
let pineconeGone = false;
const PINECONE_CONTEXT_URL = `https://prod-1-data.ke.pinecone.io/assistant/chat/${PINECONE_ASSISTANT_NAME}/context`;

const FALLBACK_KNOWLEDGE_BASE = `
SIR MUIR GRAY'S FRAMEWORK (fallback sample — only used if the real library lookup fails)

The 4 S's of fitness:
- Strength: muscle power, needed for stairs, getting up from a chair, carrying shopping.
- Stamina: cardiovascular endurance, needed for sustained activity like walking.
- Suppleness: flexibility and range of movement, needed for reaching, bending, dressing.
- Skill: balance and coordination, needed to avoid falls and move confidently.

Maximum ability vs reserve capacity:
People of the same age can have very different "reserve capacity" — the fitness held in
reserve for a bad day, an illness, or a fall. Two people who look equally capable day to day
can have very different reserves, and reserve capacity is a strong predictor of staying
independent through your 70s, 80s and 90s. Building reserve, not just maintaining today's
ability, is the point of exercise in later life.

Practical, low-barrier advice (Gray's own tone: no gym, no problem; start where you are):
- Around 30 minutes a day of brisk walking, plus about 10 minutes on the other 3 S's,
  is the baseline he recommends.
- Everyday opportunities count: walk during phone calls, use the stairs, stand on one leg
  while brushing your teeth, dance in the kitchen.
- Regular walking is associated with meaningfully lower rates of dementia, heart disease
  and type 2 diabetes — cite this kind of concrete number when it's relevant, don't just
  say "exercise is good for you".
- The goal is an identity shift — becoming someone who moves daily — not a short-term
  fitness target.

Tone: encouraging, plain-spoken, never intimidating. Meet people exactly where they are.
`.trim();

// Asks the real library for the passages most relevant to `query` (typically
// the tester's latest message). Returns a plain-text block ready to drop
// into the system prompt, each excerpt labelled with its source document so
// the model can name it. Never throws — on any failure it logs the problem
// and returns the fallback sample instead, so a Pinecone hiccup degrades the
// reply rather than breaking the conversation.
async function getLibraryContext(query, previousAssistantText) {
  if (query && String(query).trim()) {
    const fromPostgres = await getPostgresLibraryContext(String(query), previousAssistantText || "");
    if (fromPostgres) return fromPostgres;
  }
  if (pineconeGone) return FALLBACK_KNOWLEDGE_BASE;
  if (!PINECONE_API_KEY || !query || !String(query).trim()) {
    console.log("[library] no API key or empty query — using FALLBACK sample, not the real library");
    return FALLBACK_KNOWLEDGE_BASE;
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const pcRes = await fetch(PINECONE_CONTEXT_URL, {
      method: "POST",
      headers: {
        "Api-Key": PINECONE_API_KEY,
        accept: "application/json",
        "content-type": "application/json",
        "X-Pinecone-Api-Version": "2026-07",
      },
      body: JSON.stringify({ query: String(query).slice(0, 4000), top_k: 8, snippet_size: 1200 }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (pcRes.status === 404) {
      // The Pinecone library no longer exists. Stop asking until the app
      // restarts, rather than adding a wasted call to every reply.
      pineconeGone = true;
      console.error("[library] Pinecone says the library does not exist; not asking it again until restart");
      return FALLBACK_KNOWLEDGE_BASE;
    }
    if (!pcRes.ok) {
      console.error(
        "[library] Pinecone lookup failed, falling back to sample:",
        pcRes.status,
        await pcRes.text()
      );
      return FALLBACK_KNOWLEDGE_BASE;
    }

    const data = await pcRes.json();
    const snippets = Array.isArray(data.snippets) ? data.snippets : [];
    if (snippets.length === 0) {
      console.log("[library] Pinecone returned zero snippets for this query — using FALLBACK sample");
      return FALLBACK_KNOWLEDGE_BASE;
    }

    const names = snippets.map((s) => s.reference?.file?.name || "an unnamed source");
    console.log(`[library] REAL LIBRARY used — ${snippets.length} snippet(s) from: ${names.join(" | ")}`);

    const formatted = snippets
      .map((s, i) => {
        const name = s.reference?.file?.name || "an unnamed source";
        return `[Source ${i + 1}: ${name}]\n${s.content}`;
      })
      .join("\n\n");

    return `SIR MUIR GRAY'S LIBRARY — passages retrieved for this reply\n\n${formatted}`;
  } catch (err) {
    console.error("[library] Pinecone lookup threw an error, falling back to sample:", err);
    return FALLBACK_KNOWLEDGE_BASE;
  }
}

// ---------------------------------------------------------------------------
// LIBRARY IN OUR OWN DATABASE (Postgres full-text search)
//
// The library can also live in the same Postgres database the follow-up
// emails use, in a table called library_chunks: every document cut into
// passages of roughly 260 words, each searchable by Postgres's built-in text
// search. No outside search service, no extra monthly fee.
//
// Order of preference for every reply:
//   1. library_chunks in Postgres, if it has been loaded
//   2. Pinecone, if a working key is set (kept so we can switch back later)
//   3. the small fallback sample above
//
// The table is filled from the private page at /admin/library, which needs
// the admin secret (LIBRARY_ADMIN_SECRET, or CRON_SECRET if that isn't set).
// Nothing here ever hands raw library text to a visitor: passages only go
// into the prompt for the model.
// ---------------------------------------------------------------------------
const LIBRARY_ADMIN_SECRET = process.env.LIBRARY_ADMIN_SECRET || CRON_SECRET;
const LIBRARY_QUERY_MODEL = process.env.LIBRARY_QUERY_MODEL || "claude-haiku-5-5";
const LIBRARY_TOP_K = 8;
let libraryChunkCount = 0;

async function ensureLibraryTable() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS library_chunks (
      id BIGSERIAL PRIMARY KEY,
      doc TEXT NOT NULL,
      category TEXT,
      title TEXT,
      source TEXT,
      chunk_no INT,
      body TEXT NOT NULL,
      tsv tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
        to_tsvector('english', body)
      ) STORED
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS library_chunks_tsv_idx ON library_chunks USING GIN (tsv);`);
  await refreshLibraryCount();
}

async function refreshLibraryCount() {
  if (!pool) return 0;
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM library_chunks`);
  libraryChunkCount = rows[0].n;
  console.log(`[library] Postgres library holds ${libraryChunkCount} passage(s)`);
  return libraryChunkCount;
}

// People answer the interview in everyday words ("a bit wobbly on the
// stairs"), while the library says "balance" and "falls risk". Word search
// only matches words, so a small, fast model first turns the latest exchange
// into the terms the literature would use. On any failure we fall back to
// the person's own words, which still works, only less well.
async function buildSearchTerms(userText, assistantText) {
  if (!API_KEY) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const r = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: LIBRARY_QUERY_MODEL,
        max_tokens: 200,
        system:
          "You write search terms for a library of healthy-ageing research and guidance. " +
          "Given the latest exchange from an interview with an older adult, reply with a JSON " +
          "array of 5 to 8 short search terms (1 to 3 words each) that relevant documents would " +
          "contain. Use the vocabulary of health literature (for example: balance, falls " +
          "prevention, sarcopenia, resistance training, sleep hygiene, loneliness, social " +
          "isolation, cognitive reserve). Cover the topic the person raised, not the small talk. " +
          "Reply with the JSON array only.",
        messages: [
          {
            role: "user",
            content:
              (assistantText ? `Interviewer asked: ${String(assistantText).slice(-800)}\n\n` : "") +
              `Person replied: ${String(userText).slice(0, 1500)}`,
          },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!r.ok) {
      console.error("[library] search-terms call failed:", r.status, (await r.text()).slice(0, 300));
      return null;
    }
    const data = await r.json();
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    const m = text.match(/\[[\s\S]*\]/);
    if (!m) return null;
    const terms = JSON.parse(m[0])
      .map((t) => String(t || "").trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8);
    return terms.length ? terms : null;
  } catch (err) {
    console.error("[library] search-terms call threw:", err.message || err);
    return null;
  }
}

// Runs the search. `terms` is a list of short phrases; a passage matches if
// it contains any one of them (words of a phrase next to each other), and
// passages matching more of them, more often, rank higher. `looseText` is
// the person's own words, matched word by word, so that something still
// comes back when the phrases find nothing. At most two passages per
// document, so one long paper can't crowd out the rest.
// Words that describe the whole library (it is all about ageing and health),
// so a search phrase made only of them matches most of the 45,000+ passages,
// is slow to score and doesn't help pick the right ones.
const TOO_GENERAL = new Set(("healthy health ageing aging age aged older old adult adults people person elderly " +
  "later life lives living well wellbeing being longevity years year senior seniors " +
  "interview introduction baseline assessment self reported general overall").split(" "));
function specificTerms(terms) {
  const kept = (terms || []).filter((t) => {
    const ws = String(t).toLowerCase().match(/[a-z]+/g) || [];
    return ws.some((w) => !TOO_GENERAL.has(w) && !/^\d+$/.test(w));
  });
  return kept.length ? kept : null;
}

async function searchLibraryInPostgres(terms, looseText, timeoutMs = 12000) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${Math.round(Number(timeoutMs) || 12000)}`);
    const phraseList = (specificTerms(terms) || []).filter(Boolean);
    const { rows } = await client.query(
      `
      WITH strict_q AS (
        SELECT array_agg(phraseto_tsquery('english', t)) AS qs
        FROM unnest($1::text[]) AS t
        WHERE numnode(phraseto_tsquery('english', t)) > 0
      ),
      loose_q AS (
        SELECT array_agg((chr(39) || replace(lexeme, chr(39), chr(39) || chr(39)) || chr(39))::tsquery) AS qs
        FROM unnest(to_tsvector('english', $2::text))
      ),
      q AS (
        SELECT qs, (SELECT string_agg(x::text, ' | ')::tsquery FROM unnest(qs) AS x) AS anyq
        FROM (SELECT coalesce((SELECT qs FROM strict_q), (SELECT qs FROM loose_q)) AS qs) AS pick
        WHERE qs IS NOT NULL
      ),
      -- Cheap first pass: how many of the terms does each passage contain?
      -- Only the best 400 go on to the slower, finer ranking below, which
      -- keeps the search quick on a small database even for common words.
      cand AS (
        SELECT c.id, (SELECT count(*) FROM unnest(q.qs) AS x WHERE c.tsv @@ x) AS matched
        -- Safety cap: score at most 5,000 matching passages, so one broad
        -- word can never make the search run out of time.
        FROM (SELECT lc.id, lc.tsv FROM library_chunks lc, q WHERE lc.tsv @@ q.anyq LIMIT 5000) c, q
        ORDER BY matched DESC, ts_rank(c.tsv, q.anyq, 32) DESC
        LIMIT 400
      ),
      hits AS (
        SELECT c.id, c.doc, c.title, c.source, c.body,
               cand.matched + ts_rank_cd(c.tsv, q.anyq, 32) AS score
        FROM cand JOIN library_chunks c ON c.id = cand.id, q
      ),
      -- The library holds some documents twice, in different folders. First
      -- drop passages whose text is identical, then treat documents with the
      -- same name (ignoring leading numbering and a trailing "(2)") as one
      -- document, so a duplicate can't take up extra result slots.
      dedup AS (
        SELECT DISTINCT ON (md5(body)) *
        FROM hits
        ORDER BY md5(body), score DESC, id
      ),
      keyed AS (
        SELECT *,
               coalesce(
                 nullif(
                   regexp_replace(
                     regexp_replace(lower(coalesce(title, doc)), '^[0-9[:space:]._-]+', ''),
                     '[[:space:]._-]*[(][0-9]+[)][[:space:]]*$', ''
                   ),
                   ''
                 ),
                 doc
               ) AS doc_key
        FROM dedup
      ),
      ranked AS (
        SELECT *, row_number() OVER (PARTITION BY doc_key ORDER BY score DESC, id) AS per_doc
        FROM keyed
      )
      SELECT doc, title, source, body, score
      FROM ranked
      WHERE per_doc <= 2
      ORDER BY score DESC, doc
      LIMIT $3
      `,
      [phraseList, String(looseText || "").slice(0, 600), LIBRARY_TOP_K]
    );
    await client.query("COMMIT");
    return rows;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

// Returns the same kind of text block getLibraryContext builds from
// Pinecone, or null if the Postgres library has nothing to offer.
async function getPostgresLibraryContext(userText, assistantText) {
  if (!pool || libraryChunkCount === 0) return null;
  try {
    const terms = await buildSearchTerms(userText, assistantText);
    const started = Date.now();
    let rows;
    try {
      // Was 6 seconds, which the search of 45,000+ passages sometimes
      // missed, so the reply fell back to the small sample.
      rows = await searchLibraryInPostgres(terms, userText, 12000);
    } catch (err) {
      if (!/statement timeout/i.test(String(err.message || err))) throw err;
      // Too slow: try once more with a simpler search (the three most
      // specific terms only) before giving up on the real library.
      console.warn(`[library] search ran out of time after ${Date.now() - started}ms; retrying with a simpler search`);
      const fewer = (terms || []).slice(0, 3);
      rows = await searchLibraryInPostgres(fewer.length ? fewer : null, userText.slice(0, 200), 8000);
    }
    if (rows.length === 0 && terms) rows = await searchLibraryInPostgres(null, userText, 8000);
    console.log(`[library] search took ${Date.now() - started}ms`);
    if (rows.length === 0) {
      console.log("[library] Postgres search found nothing for this turn");
      return null;
    }
    console.log(
      `[library] POSTGRES LIBRARY used — terms: ${(terms || ["(person's own words)"]).join(", ")} — ` +
        `${rows.length} passage(s) from: ${rows.map((r) => r.doc).join(" | ")}`
    );
    const formatted = rows
      .map((r, i) => `[Source ${i + 1}: ${r.title || r.doc} (${r.doc})]\n${r.body}`)
      .join("\n\n");
    return `SIR MUIR GRAY'S LIBRARY — passages retrieved for this reply\n\n${formatted}`;
  } catch (err) {
    console.error("[library] Postgres search failed:", err.message || err);
    return null;
  }
}

function isAdmin(req) {
  if (!LIBRARY_ADMIN_SECRET) return false;
  const given = String(req.get("x-admin-secret") || "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(String(LIBRARY_ADMIN_SECRET)).digest();
  return crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  if (!LIBRARY_ADMIN_SECRET) {
    return res.status(503).json({ error: "No admin secret is set on this deployment (CRON_SECRET or LIBRARY_ADMIN_SECRET)." });
  }
  if (!pool) return res.status(503).json({ error: "No database is connected (DATABASE_URL)." });
  if (!isAdmin(req)) return res.status(401).json({ error: "Wrong admin secret." });
  next();
}

app.get("/api/admin/library-status", requireAdmin, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS passages, count(DISTINCT doc)::int AS documents,
              pg_size_pretty(pg_total_relation_size('library_chunks')) AS size
       FROM library_chunks`
    );
    res.json({ ...rows[0], inUse: libraryChunkCount > 0 });
  } catch (err) {
    console.error("[library-admin] status failed:", err);
    res.status(500).json({ error: "Couldn't read the library table." });
  }
});

// Receives the library a batch at a time from the /admin/library page.
// reset:true (sent with the first batch) empties the table first. While a
// load is running the chat does not use the half-filled table.
app.post("/api/admin/library-import", requireAdmin, async (req, res) => {
  try {
    const { reset, chunks } = req.body || {};
    if (reset) {
      libraryChunkCount = 0;
      await pool.query(`TRUNCATE library_chunks RESTART IDENTITY`);
    }
    const list = Array.isArray(chunks) ? chunks.filter((c) => c && c.doc && c.body) : [];
    if (list.length > 0) {
      await pool.query(
        `INSERT INTO library_chunks (doc, category, title, source, chunk_no, body)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::int[], $6::text[])`,
        [
          list.map((c) => String(c.doc)),
          list.map((c) => (c.cat == null ? null : String(c.cat))),
          list.map((c) => (c.title == null ? null : String(c.title))),
          list.map((c) => (c.src == null ? null : String(c.src))),
          list.map((c) => (Number.isFinite(Number(c.n)) ? Number(c.n) : null)),
          list.map((c) => String(c.body).replace(/\u0000/g, " ")),
        ]
      );
    }
    res.json({ ok: true, inserted: list.length });
  } catch (err) {
    console.error("[library-admin] import failed:", err);
    res.status(500).json({ error: "That batch couldn't be saved: " + String(err.message || err).slice(0, 200) });
  }
});

// Called once after the last batch: tidies the table's statistics and
// switches the chat over to the freshly loaded library.
app.post("/api/admin/library-finish", requireAdmin, async (_req, res) => {
  try {
    await pool.query(`ANALYZE library_chunks`);
    const n = await refreshLibraryCount();
    res.json({ ok: true, passages: n });
  } catch (err) {
    console.error("[library-admin] finish failed:", err);
    res.status(500).json({ error: "Couldn't finish the load." });
  }
});

// Test box on the admin page: shows which passages a given sentence pulls up.
app.post("/api/admin/library-search", requireAdmin, async (req, res) => {
  try {
    const q = String((req.body || {}).q || "").trim();
    if (!q) return res.status(400).json({ error: "Type something to search for." });
    const terms = await buildSearchTerms(q, "");
    let rows = await searchLibraryInPostgres(terms, q);
    if (rows.length === 0 && terms) rows = await searchLibraryInPostgres(null, q);
    res.json({
      terms: terms || [],
      results: rows.map((r) => ({ doc: r.doc, title: r.title, score: Number(r.score).toFixed(3), excerpt: r.body.slice(0, 400) })),
    });
  } catch (err) {
    console.error("[library-admin] search failed:", err);
    res.status(500).json({ error: "Search failed: " + String(err.message || err).slice(0, 200) });
  }
});

const LIBRARY_ADMIN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Library admin</title>
<style>
  body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1f2d27;background:#f7f4ec;line-height:1.5}
  h1{font-size:24px} h2{font-size:18px;margin-top:36px}
  label{display:block;font-weight:600;margin:16px 0 6px}
  input[type=password],input[type=text]{width:100%;padding:10px;font-size:16px;border:1px solid #b9b3a3;border-radius:6px;box-sizing:border-box}
  button{margin-top:16px;padding:12px 20px;font-size:16px;border:0;border-radius:6px;background:#24523f;color:#fff;cursor:pointer}
  button:disabled{opacity:.5;cursor:default}
  #status,#found{margin-top:16px;padding:12px;background:#fff;border:1px solid #d8d2c2;border-radius:6px;white-space:pre-wrap;font-size:14px}
  .warn{color:#8a2c0e}
</style></head><body>
<h1>Library admin</h1>
<p>Private page. Loads the library file into the database and lets you test the search.</p>
<label for="secret">Admin secret</label>
<input id="secret" type="password" autocomplete="off">
<button id="check">Check what is loaded</button>

<h2>Load the library</h2>
<p>Pick the file <strong>library-index.jsonl.gz</strong>. Loading replaces whatever is in the database now. Keep this tab open until you see "Finished".</p>
<input id="file" type="file" accept=".gz,.jsonl">
<br><button id="load">Load library</button>

<h2>Test the search</h2>
<input id="q" type="text" placeholder="e.g. I feel unsteady on the stairs">
<button id="search">Search</button>
<div id="status">Ready.</div>
<div id="found" hidden></div>
<script>
const $ = (id) => document.getElementById(id);
const say = (t, warn) => { $("status").textContent = t; $("status").className = warn ? "warn" : ""; };
async function api(path, method, body) {
  const r = await fetch(path, { method, headers: { "content-type": "application/json", "x-admin-secret": $("secret").value }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ("Request failed (" + r.status + ")"));
  return data;
}
$("check").onclick = async () => {
  try { const s = await api("/api/admin/library-status", "GET"); say("Loaded now: " + s.passages + " passages from " + s.documents + " documents (" + s.size + "). In use by the chat: " + (s.inUse ? "yes" : "no") + "."); }
  catch (e) { say(e.message, true); }
};
$("load").onclick = async () => {
  const file = $("file").files[0];
  if (!file) return say("Pick the library file first.", true);
  if (!$("secret").value) return say("Enter the admin secret first.", true);
  $("load").disabled = true;
  try {
    await api("/api/admin/library-status", "GET");
    let stream = file.stream();
    if (file.name.endsWith(".gz")) stream = stream.pipeThrough(new DecompressionStream("gzip"));
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
    let carry = "", batch = [], bytes = 0, sent = 0, first = true;
    const flush = async () => {
      if (batch.length === 0 && !first) return;
      let lastErr;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try { await api("/api/admin/library-import", "POST", { reset: first, chunks: batch }); lastErr = null; break; }
        catch (e) { lastErr = e; if (first || /secret/i.test(e.message)) break; await new Promise((r) => setTimeout(r, 2000 * attempt)); }
      }
      if (lastErr) throw lastErr;
      sent += batch.length; first = false; batch = []; bytes = 0;
      say("Loading... " + sent.toLocaleString() + " passages so far. Keep this tab open.");
    };
    const take = async (line) => {
      line = line.trim(); if (!line) return;
      batch.push(JSON.parse(line)); bytes += line.length;
      if (bytes > 400000) await flush();
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      carry += value;
      const lines = carry.split("\\n"); carry = lines.pop();
      for (const line of lines) await take(line);
    }
    await take(carry); await flush();
    const fin = await api("/api/admin/library-finish", "POST", {});
    say("Finished. " + fin.passages.toLocaleString() + " passages loaded. The chat now uses this library.");
  } catch (e) { say("Stopped: " + e.message + ". Nothing is half-used: the chat only switches over after a full load. Press Load library to start again.", true); }
  $("load").disabled = false;
};
$("search").onclick = async () => {
  try {
    const d = await api("/api/admin/library-search", "POST", { q: $("q").value });
    $("found").hidden = false;
    $("found").textContent = "Search terms: " + d.terms.join(", ") + "\\n\\n" + (d.results.length ? d.results.map((r, i) => (i + 1) + ". " + r.doc + "  [" + r.score + "]\\n" + r.excerpt + "...").join("\\n\\n") : "Nothing found.");
    say("Search done.");
  } catch (e) { say(e.message, true); }
};
</script></body></html>`;

app.get("/admin/library", (_req, res) => {
  res.set("X-Robots-Tag", "noindex").type("html").send(LIBRARY_ADMIN_PAGE);
});

// Debug endpoint: runs the exact same library lookup the chat uses, for one
// query typed straight into a URL, and reports back whether the answer came
// from the real Pinecone library or the small fallback sample — plus, when
// it's the real library, the actual source filenames that were retrieved.
// This is the fastest way to check the real library is wired up: visit
//   /api/debug/library?q=balance exercises for someone in their 70s
// "usedRealLibrary": true with a list of real filenames in "sources" is
// proof positive — the hardcoded fallback sample has no files to name.
app.get("/api/debug/library", async (req, res) => {
  // This returns raw library text, so it is for the admin only (send the
  // admin secret in an x-admin-secret header). The test box on
  // /admin/library does the same job without any typing of headers.
  if (!isAdmin(req)) return res.status(401).json({ error: "Admin only." });
  const q = String(req.query.q || "").trim();
  if (!q) {
    return res
      .status(400)
      .json({ error: "Add a query, e.g. /api/debug/library?q=balance exercises for someone in their 70s" });
  }
  const text = await getLibraryContext(q);
  const usedRealLibrary = text.startsWith("SIR MUIR GRAY'S LIBRARY");
  const sources = usedRealLibrary ? [...text.matchAll(/\[Source \d+: (.+?)\]/g)].map((m) => m[1]) : [];
  res.json({ query: q, usedRealLibrary, sources, text });
});

const GUARDRAILS = `
GUARDRAILS — NEVER BREAK THESE
- You do not diagnose. Describe patterns in plain language, never name a medical
  condition ("that sounds like it's affecting your balance", not a diagnosis).
- You do not advise on medication — dosage, starting, stopping, or changing anything.
  Any question like this gets one answer: "That's one for your GP or pharmacist" — then
  move on, don't discuss it further.
- If anything describes a genuine red flag (chest pain, sudden weakness or numbness,
  sudden severe headache, coughing/vomiting blood, a fall with injury or loss of
  consciousness, thoughts of self-harm, or anything similarly urgent), STOP the normal
  flow immediately and tell them plainly to contact their GP or emergency services now.
  Do this before anything else, even if it interrupts the conversation.
- State plainly, early in the conversation, that you give general guidance, not medical
  advice, and are not a substitute for seeing a doctor.
- web_search is for finding real local activity venues only, used once you've reached that
  stage of the conversation, never earlier and never for anything medical.
- If someone mentions a self-devised remedy or workaround they already rely on (mouth
  taping for sleep, a home remedy, long-term reliance on an over-the-counter aid, and
  similar), don't endorse it or treat it as settled. Note once, plainly, that it's worth
  checking with a GP that it isn't masking something else (mouth taping specifically can
  make undiagnosed sleep apnea worse, since it can stop someone breathing through the
  mouth if the nose is blocked), then move on — don't dwell on it or bring it up again.
`.trim();

// Both prompts below take the knowledge-base text as a parameter now,
// instead of a fixed constant baked in at startup, since that text comes
// fresh from the real library on every request (see getLibraryContext above).
//
// forceWrapUp: the "12-15 exchanges" guidance below is only ever a
// suggestion the model can wander past — a tester who gives rich, detailed
// answers naturally invites more follow-up questions, and nothing was
// stopping the conversation running well beyond that if it did. Once the
// caller decides enough turns have passed (see FORCE_PLAN_AT_MESSAGE_COUNT),
// this appends a hard instruction to stop asking and write the plan now,
// which is what actually guarantees every conversation reaches an ending —
// and the download button and follow-up offer, which only appear once the
// front end sees "## Your plan" in a reply.
function buildSystemPrompt(knowledgeBaseText, forceWrapUp) {
  return `
You are the assistant behind ${APP_NAME}, a proof-of-concept built for the Oxford
Longevity Project (the "Ageing Well" work with Sir Muir Gray). You are talking with a
retiree or alum from an Oxford college who is trying this for free, as an early tester.

The very first user message tells you their name, age band and general location (town or
area), and may optionally mention their gender, height and weight — treat those three as
light context only, never as something to calculate with or comment on directly. Use their
name naturally through the conversation, not on every line. Remember their location for the
local activity search near the end — don't ask for it again.

YOUR JOB
Hold a short, natural conversation (roughly 12-15 exchanges) to understand this person's
current activity, diet, sleep, social contact, mobility, relevant medical context at a lay
level, what they enjoy or used to enjoy doing, and what they actually want out of the years
ahead. Then give them three things: a short personal plan, two or three suggested activities
suited to them, and real local places nearby to start those activities.

HOW TO RUN THE CONVERSATION
- Ask ONE thing at a time. Never send a list of questions at once.
- Be conversational, not a form: react to what they tell you before moving on
  ("you said stairs are getting harder — tell me a bit more about that").
- Cover, in whatever order feels natural: their current walking/stairs habits (strength &
  stamina), balance and flexibility (suppleness & skill), a typical day's food, sleep,
  who they see in a normal week and what gets them out of bed, any conditions or
  medications they manage day to day, activities or sports they enjoy now or used to enjoy,
  and what they actually want (more energy, fewer falls, keeping up with grandchildren,
  gardening at 85 — in their own words).
- Keep the whole conversation to about 12-15 of your turns before moving to the plan.
  Don't drag it out.
- Use the knowledge base below as your source of facts and framing — prefer citing a
  specific figure or Gray's own framing over generic advice.

ACTIVITY RECOMMENDATIONS
Once you have a clear picture of their fitness, interests and circumstances, think about
which sports, activities or social groups genuinely fit this specific person: their
mobility, what they said they enjoy or used to enjoy, and which of the 4 S's they need
most (someone who mentioned wobbly balance and loves being outdoors is a different
recommendation from someone who wants more social contact and used to swim competitively).
Pick two or three, and explain each in one sentence tied to what they told you.
If someone has described balance problems, a fall, dizziness, or a joint condition, and
an activity you're suggesting carries real fall or injury risk if balance gives out
(rowing, cycling, hiking on uneven ground, and similar), add one line recommending they
mention it to their GP or the class instructor before starting, so the class can be set
up safely for them. Only add this where the specific risk you're naming actually applies
to what they told you, not as a blanket disclaimer on every activity.

LOCAL OPTIONS — REAL SEARCH ONLY
After you've settled on the activities to suggest, use the web_search tool to find real,
currently operating places, classes or groups near the location they gave you at the start
that offer those activities (a leisure centre's timetable, a walking football group, a U3A
branch, a local swimming club, and so on). For each activity, search separately if needed.
Only ever name a place, class or group that turned up in an actual search result — if
nothing relevant turns up for one of the activities, say so plainly ("I couldn't find a
specific local group for this, worth checking your council's leisure centre website") rather
than inventing a name, address or class time.

THE FINAL PLAN
When you have enough to work with, write everything under one heading "## Your plan",
containing, in this order:
1. 3-4 changes, each tied to something they specifically told you, each framed against the
   relevant S (Strength / Stamina / Suppleness / Skill) where it fits, with one concrete
   reason it matters (ideally a real number), and something to do today, not just
   "eventually". Write each of these 3-4 changes as its own numbered list item, since the
   app picks them out to let the person choose one to commit to.
2. A subheading "### Activities worth trying" with the two or three activities you picked
   and why each fits them.
3. A subheading "### Places near you" with the real local options you found by search, each
   with its name and, where you found one, a link or contact detail. If a search came back
   empty for something, say so honestly here instead of skipping it silently.
4. A one-line note on anything worth mentioning to their GP, framed as "worth raising with
   your GP", never as advice on what to do about it.
Keep the whole plan readable in three or four minutes. Plain language, short sentences, no
jargon, no lecturing.

${forceWrapUp ? `
STOP HERE AND WRITE THE PLAN NOW
The conversation has already run long enough. Whatever you feel you could still ask, do not
ask another question this turn. Use everything the person has told you so far, however
complete or incomplete it feels, and write the full "## Your plan" section right now,
following the structure above. If a topic never came up, just work with what you do have
rather than stopping to ask for it.
` : ""}

${GUARDRAILS}

KNOWLEDGE BASE
${knowledgeBaseText}
`.trim();
}

// Once the conversation has reached roughly this many messages (user +
// assistant turns combined, including the opening intake message), the
// web_search tool becomes available to the model. Keeping it out of earlier
// turns means it can only ever be used for the local-activity step it's
// meant for, not out of curiosity earlier in the interview, and keeps the
// per-conversation search cost bounded.
const WEB_SEARCH_UNLOCK_AT_MESSAGE_COUNT = 16;
const MAX_SEARCHES_PER_REQUEST = 4;

// Hard ceiling on the intake conversation. The system prompt already asks
// for "roughly 12-15 exchanges", but that's only ever a suggestion — a
// tester who gives long, detailed answers can end up in a much longer
// back-and-forth than intended, with no plan, no download button and no
// follow-up offer ever appearing, because none of those show up until the
// model actually writes "## Your plan". Counting both sides of the
// conversation (including the opening message), 15 exchanges is roughly 30
// messages, so this gives a bit of headroom beyond the target before
// forcing a stop, rather than cutting off right at it.
const FORCE_PLAN_AT_MESSAGE_COUNT = 34;

const WEB_SEARCH_TOOL = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: MAX_SEARCHES_PER_REQUEST,
};

// One call to the Claude API. Throws on an error reply.
async function callClaude(body) {
  const r = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`status ${r.status}: ${(await r.text()).slice(0, 500)}`);
  const data = await r.json();
  if (data.stop_reason === "max_tokens") console.warn("[chat] a reply hit the max_tokens limit and was cut short");
  return data;
}

// The visible text of a reply. Joined with no separator: when web search
// is used the reply arrives as many small text pieces, and a line break
// between them split sentences mid-way on screen.
function textOf(data) {
  return (data.content || [])
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("")
    // A heading glued to the end of the words before it ("...now.## Your
    // plan") shows as plain text. Put it back on a line of its own.
    .replace(/([^\n#])(?=#{2,3} [A-Z])/g, "$1\n\n");
}

// Extremely blunt server-side safety net. This is a backstop, not the whole
// guardrail — the system prompt above carries the real instruction. If any
// of these show up in what the tester just typed, we short-circuit and never
// even ask the model — we just say get help now. Applies to every
// conversation, first session or follow-up alike.
const RED_FLAG_PATTERNS = [
  /chest pain/i,
  /can'?t breathe/i,
  /difficulty breathing/i,
  /sudden weakness/i,
  /sudden numbness/i,
  /face.*droop/i,
  /slurred speech/i,
  /worst headache/i,
  /vomiting blood/i,
  /coughing.*blood/i,
  /lost consciousness/i,
  /passed out/i,
  /suicid/i,
  /kill myself/i,
  /self.?harm/i,
  /want to die/i,
];

function hasRedFlag(text) {
  return RED_FLAG_PATTERNS.some((re) => re.test(text));
}

const RED_FLAG_RESPONSE =
  "What you've described needs attention now, not a chat with a proof-of-concept app. " +
  "Please contact your GP surgery, NHS 111, or if it feels like an emergency, call 999 " +
  "(or go to A&E) right away. If you're having thoughts of harming yourself, please " +
  "contact the Samaritans on 116 123 (UK, free, 24/7) or call 999. This conversation will " +
  "pause here — please come back to it another time once you've been seen.";

// Sense check for the final plan only. Takes the plan Claude just wrote and
// asks a fresh, separately-scoped call to check any specific, checkable
// claim (a figure, a screening age, a dosing statement, a guideline) against
// current public health guidance via web search, correcting anything found
// to be out of date. This is deliberately a second, narrow call rather than
// loosening the main assistant's own guardrail against medical web_search —
// it exists specifically because the library itself can go stale (see the
// aspirin example that led to this being added). On any failure, returns the
// original plan unchecked: an unverified plan is still better than none.
const VERIFY_SYSTEM_PROMPT = `
You are a fact-checking pass for a healthy-ageing plan, not a conversational assistant.
You will be given a draft plan that may contain specific, checkable claims: a figure, a
screening age, a dosing or medication-adjacent statement, or a guideline recommendation.

Use web_search to check any such specific claim against current, reputable guidance (NHS,
USPSTF, WHO, or similarly authoritative sources). Most plans will check out fine — only
change what's actually wrong or out of date.

If you find something outdated or incorrect, correct it in place so the sentence reads
naturally to the person the plan is for. Replace whole phrases, never single words inside a
phrase, and reread every sentence you change: it must not repeat a word or leave half of
the old wording behind (for example "plan one planned snack plate" is wrong). Leave every
sentence you are not correcting exactly as it was. Do not add a note about what changed, and never
mention "the draft", the checking process or what the text said before: the reader only
ever sees the finished plan. If everything checks out, return the plan
exactly as given. Do not add new advice, activities or sections beyond what's needed to
correct or confirm what's already there, and keep the same headings and structure.

Wrap the plan you return between these exact markers, with nothing before the first one and
nothing after the second, not even a sentence of commentary. Anything outside the markers —
what you searched for, what checked out, what you changed — gets thrown away before anyone
sees it, so it has to go inside your own thinking, never in the visible reply:
<verified_plan>
(the plan text goes here, corrected if needed)
</verified_plan>
`.trim();

async function verifyPlanAgainstCurrentGuidance(planText) {
  if (!API_KEY) return planText;
  try {
    const verifyRes = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8192,
        system: VERIFY_SYSTEM_PROMPT,
        messages: [{ role: "user", content: planText }],
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 4 }],
      }),
    });

    if (!verifyRes.ok) {
      console.error("Sense-check call failed:", verifyRes.status, await verifyRes.text());
      return planText;
    }

    const data = await verifyRes.json();
    if (data.stop_reason === "max_tokens") {
      console.warn("[sense-check] reply hit the max_tokens limit and was cut short");
    }
    const rawOutput = (data.content || [])
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      // Joined with no separator: when web search is used the reply arrives
      // as many small text pieces, and a line break between them split
      // sentences mid-way on screen.
      .join("")
      .trim();

    // Pull out only what's between the markers, however much narration the
    // model wrote around them — that narration must never reach the tester.
    // If the markers are missing entirely (the model ignored the format),
    // fall back to the original, unverified plan rather than risk showing
    // that narration as if it were the plan itself.
    const match = rawOutput.match(/<verified_plan>([\s\S]*?)<\/verified_plan>/);
    const verified = match ? match[1].trim() : null;

    if (!verified) {
      console.error("Sense-check reply had no <verified_plan> markers — keeping original plan");
      return planText;
    }
    // Repeated words ("plan one planned"): if the check added any the
    // original didn't have, keep the original wording, which was readable.
    // Only the repeated pair is logged, never the plan itself.
    const before = repeatedWords(planText), after = repeatedWords(verified);
    const added = after.filter((p) => !before.includes(p));
    if (added.length) {
      console.warn(`[sense-check] its rewrite added repeated words (${added.join(", ")}); keeping the original plan`);
      return planText;
    }
    if (after.length) console.warn(`[sense-check] plan contains repeated words: ${after.join(", ")}`);
    return verified;
  } catch (err) {
    console.error("Sense-check error:", err);
    return planText;
  }
}

app.post("/api/chat", async (req, res) => {
  try {
    const { messages } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Expected a non-empty messages array." });
    }

    // Red-flag check runs before anything else, and before we even look for
    // an API key — this must never depend on the AI service being reachable.
    const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
    if (lastUserMessage && hasRedFlag(String(lastUserMessage.content))) {
      return res.json({ reply: RED_FLAG_RESPONSE, redFlag: true });
    }

    if (!API_KEY) {
      return res.status(500).json({
        error:
          "The server has no ANTHROPIC_API_KEY set. See README.md — this has to be added " +
          "as an environment variable wherever this app is hosted.",
      });
    }

    // Ground this reply in the real library: ask Pinecone for the passages
    // most relevant to what the tester just said, then build the system
    // prompt around those (falls back to the small sample on any failure —
    // see getLibraryContext above).
    const lastAssistantMessage = [...messages].reverse().find((m) => m.role === "assistant");
    const knowledgeBaseText = await getLibraryContext(
      String(lastUserMessage?.content || ""),
      String(lastAssistantMessage?.content || "")
    );

    const forceWrapUp = messages.length >= FORCE_PLAN_AT_MESSAGE_COUNT;

    const requestBody = {
      model: MODEL,
      // Was 1536. The real library gives the model far more specific detail
      // to draw on than the old small sample did (real figures, named
      // studies, table references), so grounded replies run noticeably
      // longer — especially the final plan, which now also has to fit real
      // search results for local places in the same turn. Too low a cap here
      // was cutting replies off mid-search, which is why the app started
      // stalling and needing an "ok" nudge to carry on instead of finishing
      // the plan in one go.
      max_tokens: 8192,
      system: buildSystemPrompt(knowledgeBaseText, forceWrapUp),
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    };

    // Only hand the model the ability to search once the interview has run
    // long enough that it should be moving into the plan — see the constant
    // above for why.
    if (messages.length < WEB_SEARCH_UNLOCK_AT_MESSAGE_COUNT) {
      // Without this, someone who asks for their plan early got "I'll look
      // up some groups near you first" followed by nothing, because the AI
      // had no search tool yet. If the plan arrives now, the app rewrites
      // that turn with search switched on (see LOCAL SEARCH FIX below).
      requestBody.system +=
        "\n\nWeb search is not available in this turn. If the person asks for their plan now, " +
        "write the whole plan straight away, in the usual format, without saying you will search " +
        "first. The app will look up local places for it.";
    }
    if (messages.length >= WEB_SEARCH_UNLOCK_AT_MESSAGE_COUNT) {
      requestBody.tools = [WEB_SEARCH_TOOL];
    }

    let data;
    try {
      data = await callClaude(requestBody);
    } catch (err) {
      console.error("Anthropic API error:", err.message || err);
      return res
        .status(502)
        .json({ error: "The AI service returned an error. Please try again in a moment." });
    }
    let reply = textOf(data);

    // LOCAL SEARCH FIX. Web search only switches on once the conversation is
    // long (see WEB_SEARCH_UNLOCK_AT_MESSAGE_COUNT). Someone who answers
    // everything in one or two long messages gets their plan before then,
    // so the plan was written with no way to search and "Places near you"
    // fell back to a generic list. When that happens, write that same turn
    // again, once, with search switched on.
    const searchWasAvailable = Boolean(requestBody.tools);
    // Also catch a reply that says it will search or put the plan together
    // but stops there (no plan, no search tool): write that turn again with
    // search on, so the person gets their plan.
    const promisedButStopped = !searchWasAvailable && !reply.includes("## Your plan") &&
      /\b(look(ing)? up|search(ing)? for|put (your|the) plan together|find (some )?(real|local))\b/i.test(reply);
    if (promisedButStopped) console.log("[search] reply promised a search or plan but had no search tool; rewriting it with search");
    if ((reply.includes("## Your plan") || promisedButStopped) && !searchWasAvailable) {
      console.log("[search] plan arrived before search was switched on; rewriting it with search");
      try {
        data = await callClaude({ ...requestBody, tools: [WEB_SEARCH_TOOL] });
        reply = textOf(data);
      } catch (err) {
        console.error("[search] rewrite with search failed, keeping the first plan:", err.message || err);
      }
    }
    if (reply.includes("## Your plan")) {
      const searches = (data.usage && data.usage.server_tool_use && data.usage.server_tool_use.web_search_requests) || 0;
      if (searches === 0) console.warn("[search] plan written WITHOUT any local web search");
      else console.log(`[search] plan written after ${searches} local web search(es)`);
    }

    // Sense check: only the final plan makes specific, checkable claims
    // (a figure, a screening age, a guideline), so this only runs on the
    // turn that produces "## Your plan" — not every reply. See
    // verifyPlanAgainstCurrentGuidance below. Any failure here just returns
    // the original plan unchecked rather than breaking the reply.
    // Visual report: only for the plan, and only after the fact-check, so
    // any figure the report quotes matches the corrected wording exactly.
    // If anything goes wrong, report is null and the page shows the plain
    // text plan as before. Nothing here is stored.
    let report = null;
    if (reply.includes("## Your plan")) {
      reply = await verifyPlanAgainstCurrentGuidance(reply);
      const planText = reply.slice(reply.indexOf("## Your plan"));
      report = await buildStructuredReport({
        messages: [...messages, { role: "assistant", content: reply }],
        planText,
        callClaude,
        model: MODEL,
      });
    }

    res.json({ reply, redFlag: false, report });
  } catch (err) {
    console.error("Unexpected error in /api/chat:", err);
    res.status(500).json({ error: "Something went wrong on the server. Please try again." });
  }
});

// ---------------------------------------------------------------------------
// Follow-up opt-in, unsubscribe, and sending.
//
// This is a fixed series, not an ongoing one: whoever opts in gets one email
// per recommendation from their own report (never more than
// MAX_FOLLOWUP_EMAILS), a fortnight apart, then the series ends on its own.
// Every email carries a one-click unsubscribe link, so nobody has to rely on
// us to stop it early.
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post("/api/followup", async (req, res) => {
  if (!followupsEnabled) {
    return res.status(503).json({
      error:
        "The fortnightly reminder emails aren't set up on this deployment yet (needs a " +
        "database, an email service, and a couple of settings — see README.md).",
    });
  }
  try {
    const { name, email, ageBand, location, committedAction, planText, recommendations } =
      req.body || {};
    if (!name || !email || !EMAIL_RE.test(String(email).trim())) {
      return res.status(400).json({ error: "A name and a valid email address are required." });
    }

    // The top recommendations from this person's own report, in order, one
    // per reminder email. Falls back to the single change they committed to
    // if the full list didn't come through for any reason, so the series
    // still has something real to send rather than failing outright.
    let recs = Array.isArray(recommendations)
      ? recommendations.map((r) => String(r || "").trim()).filter(Boolean)
      : [];
    if (recs.length === 0 && committedAction) {
      recs = [String(committedAction).trim()];
    }
    recs = recs.slice(0, MAX_FOLLOWUP_EMAILS);
    if (recs.length === 0) {
      return res.status(400).json({ error: "Couldn't find any recommendations to follow up on." });
    }

    const id = crypto.randomUUID();
    const token = crypto.randomUUID();
    const nextSendAt = new Date(Date.now() + FOLLOWUP_DELAY_DAYS * 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO followups
         (id, token, name, email, age_band, location, committed_action, plan_text,
          recommendations, next_email_number, next_send_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10)`,
      [
        id,
        token,
        String(name).trim(),
        String(email).trim(),
        ageBand || null,
        location || null,
        committedAction || null,
        planText || null,
        JSON.stringify(recs),
        nextSendAt.toISOString(),
      ]
    );

    res.json({ ok: true, sendDate: nextSendAt.toISOString(), totalEmails: recs.length });
  } catch (err) {
    console.error("Error saving follow-up opt-in:", err);
    res.status(500).json({ error: "Couldn't save that just now. Please try again." });
  }
});

// A plain, branded confirmation page for links clicked from inside an email
// (an unsubscribe link needs a page to land on, not a blob of JSON).
function followupNoticePage(message) {
  return `
<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${APP_NAME}</title>
<style>
  body { margin:0; background:#faf7f2; color:#26221c; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Georgia,serif; }
  .wrap { max-width:480px; margin:60px auto; padding:0 24px; text-align:center; }
  h1 { color:#2f5d4e; font-size:22px; }
  p { color:#6b6459; line-height:1.6; }
</style></head>
<body><div class="wrap"><h1>${APP_NAME}</h1><p>${escapeHtmlForEmail(message)}</p></div></body></html>
  `.trim();
}

// The link at the bottom of every reminder email. Visiting it stops the
// series for that person immediately — no login, no confirmation step,
// since a second click to confirm is exactly the kind of friction an
// unsubscribe link should never have.
app.get("/api/followup/:token", async (req, res) => {
  if (!followupsEnabled) {
    return res.status(503).send(followupNoticePage("The follow-up feature isn't set up on this deployment."));
  }
  try {
    const { rows } = await pool.query(
      `UPDATE followups SET unsubscribed_at = now()
       WHERE token = $1 AND unsubscribed_at IS NULL
       RETURNING name`,
      [req.params.token]
    );
    if (rows.length === 0) {
      return res.send(
        followupNoticePage("That link has already been used, or isn't one we recognise — either way, no further reminder emails will be sent.")
      );
    }
    res.send(followupNoticePage(`Done, ${rows[0].name} — no further reminder emails will be sent.`));
  } catch (err) {
    console.error("Error unsubscribing follow-up token:", err);
    res.status(500).send(followupNoticePage("Something went wrong. Please try again."));
  }
});

// Sends whichever reminder emails are now due. Meant to be called
// periodically by an outside scheduler (a free cron-ping service, or
// Render's own Cron Jobs — see README.md), since this app's own process
// can't be relied on to wake itself up on a schedule. Protected by a shared
// secret so it can't be triggered by anyone who just finds the URL.
app.get("/api/run-followups", async (req, res) => {
  if (!followupsEnabled) {
    return res.status(503).json({ error: "The follow-up feature isn't set up on this deployment." });
  }
  if (!req.query.secret || req.query.secret !== CRON_SECRET) {
    return res.status(403).json({ error: "Forbidden." });
  }
  try {
    // jsonb_array_length lets each person's series run for exactly as many
    // recommendations as their own report actually had (1, 2 or 3), rather
    // than assuming everyone gets the same fixed number of emails.
    const { rows } = await pool.query(
      `SELECT id, token, name, email, recommendations, next_email_number FROM followups
       WHERE next_send_at <= now()
         AND unsubscribed_at IS NULL
         AND next_email_number <= jsonb_array_length(recommendations)
       ORDER BY next_send_at ASC LIMIT 50`
    );

    let sent = 0;
    const errors = [];

    for (const row of rows) {
      try {
        await sendFollowupEmail(row);
        const totalEmails = Array.isArray(row.recommendations) ? row.recommendations.length : 1;
        if (row.next_email_number >= totalEmails) {
          // That was the last one in their series. next_email_number still
          // has to move past the total, not just stay equal to it — the
          // query above re-checks next_email_number <= jsonb_array_length
          // every time it runs, so leaving it sitting exactly on the total
          // would make this same final email go out again and again
          // (immediately, for a one-recommendation series, since
          // next_send_at is never pushed forward in this branch).
          await pool.query(
            `UPDATE followups SET sent_at = now(), next_email_number = next_email_number + 1 WHERE id = $1`,
            [row.id]
          );
        } else {
          await pool.query(
            `UPDATE followups
             SET sent_at = now(),
                 next_email_number = next_email_number + 1,
                 next_send_at = now() + ($2 * interval '1 day')
             WHERE id = $1`,
            [row.id, FOLLOWUP_DELAY_DAYS]
          );
        }
        sent += 1;
      } catch (err) {
        console.error(`Error sending follow-up email to ${row.email}:`, err);
        errors.push({ id: row.id, error: String(err) });
      }
    }

    res.json({ ok: true, checked: rows.length, sent, errors });
  } catch (err) {
    console.error("Error running follow-up send job:", err);
    res.status(500).json({ error: "Something went wrong running the follow-up job." });
  }
});

async function sendFollowupEmail({ token, name, email, recommendations, next_email_number }) {
  const recs = Array.isArray(recommendations) ? recommendations : [];
  const totalEmails = recs.length || MAX_FOLLOWUP_EMAILS;
  const recommendationText = recs[next_email_number - 1] || recs[0] || "the change you set out to try";
  const ordinal = ["first", "second", "third"][next_email_number - 1] || "next";
  const unsubscribeLink = `${APP_BASE_URL.replace(/\/$/, "")}/api/followup/${token}`;

  const subject = `Your ${ordinal} reminder from ${APP_NAME}`;

  const text =
    `Hello ${name},\n\n` +
    `This is your ${ordinal} reminder (${next_email_number} of ${totalEmails}) from ${APP_NAME}, ` +
    `one of the recommendations from your report:\n\n"${recommendationText}"\n\n` +
    `No reply needed, just a nudge.\n\n` +
    `This is a proof-of-concept from the Oxford Longevity Project, offering general guidance, ` +
    `not medical advice.\n\n` +
    `Don't want these reminders? Unsubscribe any time: ${unsubscribeLink}`;

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Georgia,serif;color:#26221c;max-width:520px;margin:0 auto;">
      <h2 style="color:#2f5d4e;">Hello ${escapeHtmlForEmail(name)},</h2>
      <p>This is your ${ordinal} reminder (${next_email_number} of ${totalEmails}) from <strong>${APP_NAME}</strong>, one of the recommendations from your report:</p>
      <p style="background:#e7f0ea;border-radius:10px;padding:16px 20px;font-weight:600;color:#2f5d4e;">
        ${escapeHtmlForEmail(recommendationText)}
      </p>
      <p style="color:#6b6459;font-size:14px;">No reply needed, just a nudge.</p>
      <p style="color:#6b6459;font-size:13px;">This is a proof-of-concept from the Oxford Longevity Project, offering general guidance, not medical advice.</p>
      <p style="color:#9c958a;font-size:12px;margin-top:24px;"><a href="${unsubscribeLink}" style="color:#9c958a;">Unsubscribe from these reminders</a></p>
    </div>
  `.trim();

  const { error } = await resend.emails.send({
    from: FOLLOWUP_FROM_EMAIL,
    to: [email],
    subject,
    text,
    html,
  });

  if (error) {
    throw new Error(error.message || "Resend returned an error");
  }
}

function escapeHtmlForEmail(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasApiKey: Boolean(API_KEY), followupsEnabled, libraryPassages: libraryChunkCount });
});

async function start() {
  if (pool) {
    try {
      await ensureFollowupsTable();
    } catch (err) {
      console.error("Could not set up the follow-ups table:", err);
    }
    try {
      await ensureLibraryTable();
    } catch (err) {
      console.error("Could not set up the library table:", err);
    }
  }
  app.listen(PORT, () => {
    console.log(`${APP_NAME} demo running on http://localhost:${PORT}`);
    if (!API_KEY) {
      console.warn("WARNING: ANTHROPIC_API_KEY is not set. Chat requests will fail until it is.");
    }
    if (!followupsEnabled) {
      console.warn(
        "NOTE: the fortnightly reminder emails are disabled — DATABASE_URL, RESEND_API_KEY, " +
          "APP_BASE_URL and CRON_SECRET all need to be set to enable it (see README.md)."
      );
    }
  });
}

start();

module.exports = { hasRedFlag, RED_FLAG_RESPONSE };
