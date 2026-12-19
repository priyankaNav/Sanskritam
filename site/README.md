# Sanskritam website

A static site (no build step): `index.html`, `privacy.html`, `styles.css`, `app.js`, `_headers` and `assets/`.

## Publish on Cloudflare Pages (from GitHub)
1. Push this repository to GitHub.
2. In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**, and pick `priyankaNav/Sanskritam`.
3. Build settings: **Framework preset** None, **Build command** empty, **Build output directory** `site`.
4. Click **Save and Deploy**. The site goes live at `https://<project-name>.pages.dev`, and redeploys on every push to `main`.
5. Optional: **Custom domains → Set up a custom domain** to use your own domain.

## After the extension is published
Paste the Chrome Web Store address into `STORE_URL` at the top of `app.js`. Every "Add to Chrome" button then links to the store (until then they link to GitHub).

Use `https://<project-name>.pages.dev/privacy` as the privacy policy URL in the Chrome Web Store dashboard.

## Preview locally
`cd site && python3 -m http.server 8080`, then open http://localhost:8080
