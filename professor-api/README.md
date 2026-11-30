# Professor chat service

The in-game professors (AI stand-ins for Profs. Feldman, Eichensehr and Weinrib) get their answers from this small [Cloudflare Worker](https://developers.cloudflare.com/workers/). It holds your Claude API key, so the key never appears in the public website. The Worker calls Claude Opus 5.5 and only answers from the study description in `src/study.md`.

## 1. Write the study description
Replace the placeholder in [`src/study.md`](src/study.md) with what students should be able to ask about. For example:
- what the study is
- who can take part
- what participants do and for how long
- compensation
- consent and privacy
- timeline
- contacts

The professors are told to say "I don't know" about anything that isn't in this file.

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
Put that URL in `PROF_API_DEFAULT` near the "professors" section of `../main.js`, then push. You can also try it first without changing anything by adding `?profapi=<the URL>` to the game link.

## Costs and limits
- Each answer is one Claude Opus 5.5 request at low effort, so it costs a fraction of a cent. The study text is cached between requests.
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
