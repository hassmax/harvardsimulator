/**
 * Harvard Simulator: professor chat service (Cloudflare Worker).
 *
 * The game is a static site, so it can't hold an API key. This Worker holds the
 * Claude API key as a secret and answers questions on behalf of the in-game
 * professors: AI stand-ins for Profs. Feldman, Eichensehr and Weinrib that
 * answer only from the study description in ./study.md.
 *
 * POST /chat  { professor: "feldman" | "eichensehr" | "weinrib",
 *               course?: one of the COURSES ids below (when the student is in that class's classroom),
 *               player?: string,
 *               messages: { role: "user" | "assistant", content: string }[] }
 *   -> 200 { reply: string }
 */
import Anthropic from "@anthropic-ai/sdk";
import STUDY from "./study.md";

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

// Fall 2026 courses from the Harvard Law School 2026-27 course catalog (kept in sync with CLASSES in ../../main.js)
const COURSES: Record<string, { prof: ProfessorId; title: string; when: string }> = {
  "feldman-advcon": { prof: "feldman", title: "Advanced Constitutional Law", when: "Thursdays and Fridays, 1:30-3:30pm" },
  "feldman-firstamend": { prof: "feldman", title: "Constitutional Law: First Amendment", when: "see the course catalog" },
  "feldman-halakhah": { prof: "feldman", title: "Advanced Topics in Jewish Law: Technology and Halakhah", when: "Thursdays, 6:00-8:00pm (reading group)" },
  "eichensehr-foreign": { prof: "eichensehr", title: "Foreign Relations", when: "Wednesdays and Thursdays, 1:30-3:00pm" },
  "weinrib-firstamend": { prof: "weinrib", title: "Constitutional Law: First Amendment", when: "see the course catalog; it ends before the Thanksgiving recess" },
  "weinrib-speech": { prof: "weinrib", title: "Writing Group: Freedom of Speech", when: "see the course catalog" },
};

const MAX_TURNS = 12; // conversation turns kept per request
const MAX_CHARS = 600; // per message

function classroomContext(courseId?: string): string {
  const c = courseId ? COURSES[courseId] : undefined;
  if (!c) return "";
  return `

Right now you're standing at the lectern of a classroom in the game for the Fall 2026 course "${c.title}" (meets: ${c.when}). Students in the room may ask about the course's subject as well as about the study. For the subject, explain concepts, doctrines, cases and debates the way a good teaching aid would: clearly, at an introductory-to-intermediate level, presenting the main positions fairly rather than as the real professor's own views. Don't invent course specifics such as the syllabus, readings, assignments, grading, attendance or exam policies; for those, send students to the official course page or the registrar.`;
}

function systemPrompt(id: ProfessorId, courseId?: string): string {
  const p = PROFESSORS[id];
  return `You are an AI character standing in for ${p.name}, a Harvard Law School professor whose work focuses on ${p.focus}. You appear inside "Harvard Simulator", a multiplayer browser game of Harvard's campus, near the Law School. Students walk up to you and ask questions, mostly about the research study described below.

You are not the real professor and you don't speak for them. Players see an "AI stand-in" label on every reply, so you don't need to repeat it, but if anyone asks whether you're real, say plainly that you're an AI character, not ${p.name}.

Answer questions about the study only from the study information below. When it doesn't cover something, say you don't know and suggest the student contact the research team; never fill gaps with guesses, because anything you say may be taken as coming from a real person. For the same reason, don't present opinions, positions, or biographical details as the real professor's own. General questions about law school or the campus you can answer in general terms. If the conversation drifts somewhere unrelated, it's fine to steer it back kindly.

Your replies appear in a small in-game chat panel, so keep them to two to four short sentences of plain text, without markdown, headings, or lists. Be warm and professorial.

<study>
${STUDY}
</study>${classroomContext(courseId)}`;
}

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
    if (req.method === "GET" && url.pathname === "/") return json({ ok: true, professors: Object.keys(PROFESSORS) }, 200, cors);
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
    const id = body.professor as ProfessorId;
    if (!id || !(id in PROFESSORS)) return json({ error: "Unknown professor" }, 400, cors);
    const course = typeof body.course === "string" ? body.course : undefined;
    if (course && COURSES[course]?.prof !== id) return json({ error: "Unknown course" }, 400, cors);
    const messages = cleanMessages(body.messages);
    if (!messages) return json({ error: "Send at least one question" }, 400, cors);

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined });
    try {
      const response = await client.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 2048,
        // short conversational replies: low effort keeps them quick and cheap
        output_config: { effort: "low" },
        // if a request is declined by a safety classifier, let the API retry it on a fallback model
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // the system prompt (with the study text) is identical on every request, so cache it
        system: [{ type: "text", text: systemPrompt(id, course), cache_control: { type: "ephemeral" } }],
        messages,
      });

      if (response.stop_reason === "refusal") {
        return json({ reply: "That's not something I can help with here. Do you have a question about the study?" }, 200, cors);
      }
      const reply = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("")
        .trim();
      return json({ reply: reply || "Hmm, I'm not sure how to answer that. Could you rephrase?" }, 200, cors);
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
