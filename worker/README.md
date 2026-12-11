# LadderCircus free AI proxy

A Cloudflare Worker (free plan) that lets visitors use the prompt feature without their own API key.
Your Gemini key stays on the server, each visitor gets `DAILY_LIMIT` generations per day, and only
your site's origin is answered.

## Deploy (about 5 minutes)

1. Get a free Gemini API key at Google AI Studio.
2. `npm i -g wrangler` then `wrangler login`
3. `wrangler kv namespace create QUOTA` and paste the printed id into `wrangler.toml`
4. Put your site address in `ALLOWED_ORIGINS` in `wrangler.toml` (comma-separated)
5. `wrangler secret put GEMINI_API_KEY` and paste the key
6. `wrangler deploy` and note the URL it prints, e.g. `https://laddercircus-ai.<you>.workers.dev`
7. Build the site with that URL: `VITE_AI_ENDPOINT=https://laddercircus-ai.<you>.workers.dev npm run build`

Free-tier limits of Gemini and Cloudflare change over time; check their pricing pages.
Visitors can always switch to their own Gemini or Claude key in the app's AI settings.
