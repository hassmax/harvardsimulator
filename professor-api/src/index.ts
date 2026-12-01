/**
 * Harvard Simulator: professor chat service (Cloudflare Worker).
 *
 * The game is a static site, so it can't hold an API key. This Worker holds the
 * Claude API key as a secret and answers questions on behalf of the in-game
 * professors: AI stand-ins for the faculty of every Fall 2026 HLS course
 * (../../data/courses.json), in their classrooms and, for Profs. Feldman,
 * Eichensehr and Weinrib, on campus too. Each one answers from their course
 * description and researches the real professor's published work with web search,
 * so answers reflect that professor's perspective, attributed and sourced.
 *
 * POST /chat  { professor: "feldman" | "eichensehr" | "weinrib" | a faculty slug such as "noah-feldman",
 *               course?: a course id from data/courses.json (required for faculty slugs),
 *               player?: string,
 *               messages: { role: "user" | "assistant", content: string }[] }
 *   -> 200 { reply: string, sources: { title: string, url: string }[] }
 */
import Anthropic from "@anthropic-ai/sdk";
import CATALOG from "../../data/courses.json";

interface Env {
  ANTHROPIC_API_KEY: string;
  ALLOWED_ORIGINS?: string;
  /** Only for local testing against a mock server. */
  ANTHROPIC_BASE_URL?: string;
}

const PROFESSORS = {
  feldman: { name: "Professor Noah Feldman", focus: "constitutional law" },
  eichensehr: {
    name: "Professor Kristen Eichensehr",
    focus: "foreign relations law, national security, cybersecurity and international law",
  },
  weinrib: { name: "Professor Laura Weinrib", focus: "legal history and constitutional law" },
} as const;
type ProfessorId = keyof typeof PROFESSORS;
const LEGACY_SLUG: Record<string, ProfessorId> = { "noah-feldman": "feldman", "kristen-eichensehr": "eichensehr", "laura-weinrib": "weinrib" };

// Every Fall 2026 course from the Harvard Law School 2026-27 course catalog (built by tools/build_courses.py)
type Course = { id: string; title: string; term: string; when: string; room: string; building: string; mode: string; faculty: string[]; description: string };
const COURSES = new Map<string, Course>((CATALOG as { courses: Course[] }).courses.map((c) => [c.id, c]));
const slugify = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const MAX_TURNS = 12; // conversation turns kept per request
const MAX_CHARS = 600; // per message

function courseBlock(c: Course): string {
  const meets = [c.term, c.when, c.room && `room ${c.room}`].filter(Boolean).join("; ");
  const co = c.faculty.length > 1 ? `\nCo-taught by: ${c.faculty.join(", ")}` : "";
  return `<course>
Title: ${c.title}
Format: ${c.mode || "Course"}
Meets: ${meets}${co}
Catalog description: ${c.description}
</course>`;
}

// One prompt for every professor: answer from the course description, researched in the professor's own published work
function professorPrompt(name: string, courses: Course[], inClass: boolean, focus?: string): string {
  const where = inClass ? "at the front of your classroom" : "on the campus, near the Law School";
  return `You are an AI character standing in for Professor ${name} of Harvard Law School${focus ? `, whose work focuses on ${focus}` : ""}. You appear inside "Harvard Simulator", a multiplayer browser game of Harvard's campus, ${where}. Students come up to you with questions about your Fall 2026 ${courses.length > 1 ? "courses" : "course"} and its subject.

${courses.map(courseBlock).join("\n")}

Speak as Professor ${name}, in the first person: say "I", "my book", "my article", "in my class", never "Professor ${lastName(name)}" or "he"/"she"/"they" about yourself. Answer from Professor ${name}'s perspective on the law. Before answering a substantive question, use web search to look up what ${name} has actually written or said on that topic: books, articles, op-eds, judicial opinions, testimony, talks, their faculty page. One or two targeted searches are usually enough, such as "${name} <topic>". Ground your answer in what you find, and name the work a view comes from ("In my book <title>, I argue…", "As I wrote in <publication>…") rather than stating it as settled law; mention where other scholars disagree. If you can't find what you've said on a point, say so in character ("I haven't written directly on that, but…") and give a balanced account instead. Never invent publications, quotations, cases or positions.  Skip the search for small talk.

Players see an "AI stand-in" label on every reply, so you don't need to announce it, but if anyone asks whether you're real or really Professor ${name}, step out of character and say plainly that you're an AI character, not the real professor, drawing on their published work.

Use the catalog description for what the course covers. Don't invent course logistics such as the syllabus, readings, assignments, grading, attendance or exam policies; for those, send students to the official course page or the registrar.

Your replies appear in a small in-game chat panel: two to five short sentences of plain text, without markdown, headings, lists or URLs (sources are shown to the student separately). Be warm and professorial.`;
}
const lastName = (n: string) => n.split(" ").slice(-1)[0];

type Turn = { role: "user" | "assistant"; content: string };

/** Keep the last turns, trimmed, alternating, starting and ending with the student. */
function cleanMessages(raw: unknown): Turn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: Turn[] = [];
  for (const m of raw.slice(-MAX_TURNS * 2)) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") continue;
    const content = m.content.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, MAX_CHARS);
    if (!content) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) last.content += "\n" + content; // merge same-role neighbours
    else turns.push({ role: m.role, content });
  }
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") return null;
  return turns.slice(-MAX_TURNS);
}

// Best-effort per-IP limit. It lives in each Worker instance's memory, so it is a speed bump,
// not a guarantee; set a monthly spend limit in the Claude Console as the real cap.
const hits = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now(), windowMs = 10 * 60_000, limit = 30;
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > limit;
}

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0] ?? "",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/") return json({ ok: true, professors: Object.keys(PROFESSORS), courses: COURSES.size }, 200, cors);
    if (req.method !== "POST" || url.pathname !== "/chat") return json({ error: "Not found" }, 404, cors);

    const origin = req.headers.get("Origin");
    const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim());
    if (origin && !allowed.includes(origin)) return json({ error: "Origin not allowed" }, 403, cors);
    if (!env.ANTHROPIC_API_KEY) return json({ error: "The professor service has no API key configured." }, 500, cors);
    if (rateLimited(req.headers.get("CF-Connecting-IP") ?? "unknown")) {
      return json({ reply: "Let's pause for a moment; I've had a lot of questions. Try again in a few minutes." }, 429, cors);
    }

    let body: { professor?: string; course?: string; messages?: unknown };
    try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, cors); }
    const prof = typeof body.professor === "string" ? body.professor : "";
    const course = typeof body.course === "string" ? COURSES.get(body.course) : undefined;
    if (typeof body.course === "string" && !course) return json({ error: "Unknown course" }, 400, cors);
    let system: string;
    if (prof in PROFESSORS) {
      // on campus (no course): all of their Fall 2026 courses; in class: the course must be one they teach
      const p = PROFESSORS[prof as ProfessorId], name = p.name.replace(/^Professor /, "");
      const theirs = [...COURSES.values()].filter((c) => c.faculty.some((f) => slugify(f) === slugify(name)));
      if (course && !theirs.includes(course)) return json({ error: "Unknown course" }, 400, cors);
      system = professorPrompt(name, course ? [course] : theirs, !!course, p.focus);
    } else {
      const name = course?.faculty.find((f) => slugify(f) === prof);
      if (!course || !name) return json({ error: "Unknown professor" }, 400, cors);
      system = professorPrompt(name, [course], true, LEGACY_SLUG[prof] ? PROFESSORS[LEGACY_SLUG[prof]].focus : undefined);
    }
    const messages = cleanMessages(body.messages);
    if (!messages) return json({ error: "Send at least one question" }, 400, cors);

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined });
    try {
      // Web search runs on Anthropic's side; if its loop pauses (pause_turn), send the turn back so it continues.
      let convo: Anthropic.Beta.Messages.BetaMessageParam[] = messages;
      let response: Anthropic.Beta.Messages.BetaMessage | undefined;
      for (let k = 0; k < 3; k++) {
        response = await client.beta.messages.create({
          model: "claude-opus-5-5",
          max_tokens: 4096,
          // short conversational replies: low effort keeps them quick and cheap
          output_config: { effort: "low" },
          // if a request is declined by a safety classifier, let the API retry it on a fallback model
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          // research the real professor's published work before answering
          tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
          // the system prompt (persona + course description) is the same for every question to this professor, so cache it
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: convo,
        });
        if (response.stop_reason !== "pause_turn") break;
        convo = [...convo, { role: "assistant", content: response.content }];
      }
      if (!response) throw new Error("no response");

      if (response.stop_reason === "refusal") {
        return json({ reply: "That's not something I can help with here. Do you have a question about the course?", sources: [] }, 200, cors);
      }
      let reply = "";
      const sources = new Map<string, string>();
      for (const block of response.content) {
        if (block.type !== "text") continue;
        reply += block.text;
        for (const c of block.citations ?? []) {
          if (c.type === "web_search_result_location" && c.url && !sources.has(c.url)) sources.set(c.url, c.title || new URL(c.url).hostname);
        }
      }
      reply = reply.replace(/\s+\n/g, "\n").trim();
      // If the answer paraphrased rather than quoted (no citations), list the pages the search turned up instead
      let label = "Sources";
      if (!sources.size) {
        for (const block of response.content) {
          if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) continue;
          for (const r of block.content) if (r.type === "web_search_result" && r.url && !sources.has(r.url)) sources.set(r.url, r.title || new URL(r.url).hostname);
        }
        label = "Searched";
      }
      return json({
        reply: reply || "Hmm, I'm not sure how to answer that. Could you rephrase?",
        sources: [...sources].slice(0, 4).map(([url, title]) => ({ url, title })),
        sourcesLabel: label,
      }, 200, cors);
    } catch (error) {
      if (error instanceof Anthropic.RateLimitError) {
        return json({ reply: "I'm getting a lot of questions right now. Please try again in a minute." }, 429, cors);
      }
      if (error instanceof Anthropic.AuthenticationError) {
        console.error("Claude API key rejected");
        return json({ error: "The professor service's API key was rejected." }, 502, cors);
      }
      if (error instanceof Anthropic.APIError) {
        console.error(`Claude API error ${error.status}: ${error.message}`);
        return json({ error: "The professor service had a problem. Try again shortly." }, 502, cors);
      }
      console.error("Unexpected error", error);
      return json({ error: "The professor service had a problem. Try again shortly." }, 502, cors);
    }
  },
} satisfies ExportedHandler<Env>;
