# Professor chat service

The in-game professors are AI stand-ins for the faculty of every Fall 2026 Harvard Law School course. They get their answers from this small [Cloudflare Worker](https://developers.cloudflare.com/workers/), which holds your Claude API key so the key never appears in the public website.

## How the professors answer
For every question, the Worker sends Claude Opus 5.5 two things:
- the course's description from the HLS catalog, from `../data/courses.json`, built by `tools/build_courses.py`;
- an instruction to answer from that professor's perspective on the law.

Claude then uses Anthropic's **web search** tool, up to 3 searches per answer, to look up what the professor has actually written or said on the topic: books, articles, op-eds, opinions, talks. It grounds the answer in what it finds and attributes views to specific works. If it can't find the professor's view, it says so and gives a balanced account. The cited pages come back with the answer, and the game shows them under it as "Sources".

The professors are labelled as AI stand-ins everywhere. They won't invent publications, quotes or course logistics such as the syllabus, readings or grading.

**Web search must be enabled for your organization.** You turn it on in the Claude Console's privacy/feature settings. If it's off, requests fail.

## 2. Deploy (about 5 minutes, free Cloudflare plan)
You need Node.js and a free Cloudflare account. From this folder, run each of these in turn.

Install the dependencies:

```bash
npm install
```

Log in to Cloudflare (this opens a browser):

```bash
npx wrangler login
```

Store your Claude API key as a secret. Paste the key when asked; it's encrypted and not shown again:

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

Deploy the Worker:

```bash
npx wrangler deploy
```

`wrangler deploy` prints the Worker's URL, for example `https://harvard-simulator-professors.<your-subdomain>.workers.dev`.

## 3. Connect the game
Put that URL in `PROF_API_DEFAULT` near the "professors" section of `../main.js`, then push. (This repo is already set to `https://harvard-simulator-professors.harvsim.workers.dev`.) You can also try it first without changing anything by adding `?profapi=<the URL>` to the game link.

## Costs and limits
- Each answer is one Claude Opus 5.5 request at low effort, plus up to 3 web searches. Web search is billed per search on top of tokens, so a researched answer costs a few cents. The course description is cached between requests.
- Set a **monthly spend limit** in the Claude Console. That's the real cap on what strangers with the link can cost you.
- The Worker also allows about 30 questions per 10 minutes per IP address. That limit is best-effort only, because each Cloudflare instance counts separately.
- Only `https://hassmax.github.io` and `http://localhost:8765` may call the Worker. To change that, edit `ALLOWED_ORIGINS` in `wrangler.toml`.
- If a request is declined by a safety classifier, the API automatically retries it on a fallback model (`fallbacks: "default"`). Remove those two lines in `src/index.ts` if you don't want that.

## Local testing
Create a `.dev.vars` file containing `ANTHROPIC_API_KEY=...`, then run:

```bash
npx wrangler dev
```

Then open the game with `?profapi=http://localhost:8787`.
