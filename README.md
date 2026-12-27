# KlemCAD Landing Site (`klemcad.com`)

Static site for **KlemCAD**: industrial control panel ECAD that checks CSA C22.2 No. 14/286, UL 508A, NFPA 79, CEC/NEC, and IEC 60890 rules as you design, runs natively on macOS, Windows, and Linux, and offers a free browser builder for single-cabinet builds.

See `AGENTS.md` for permanent copywriting and technical rules.

## Design & Technical Constraints

- **Zero external CDNs, zero JS frameworks, zero bundlers, zero copyleft assets.**
- **100% self-contained static output** under `public/` so GitHub Pages deploys only public site files (no workflow files or README leak onto `klemcad.com`).
- **Modern HTML5 and CSS3** with `color-scheme: light dark` (respecting OS preference with clean light and dark themes), `clamp()` responsive typography, `@container` responsive table and card layouts, native `<details>` accordions, and progressive-enhancement popover navigation.
- **Full Technical SEO:** semantic landmarks, Open Graph and Twitter Card tags, canonical URL, `robots.txt`, `sitemap.xml`, and `SoftwareApplication` + `FAQPage` JSON-LD structured data.
- **No fabricated CAD renders:** preview frames contain clearly labeled inline vector schematics with documented drop-in slots for future Playwright E2E screenshots.

## Local Preview

Serve `public/` locally with Python (zero dependencies):

```sh
python3 -m http.server 8080 --directory public
```

Then open <http://localhost:8080/>.

## Repository Layout

```text
AGENTS.md                      # Permanent audience, copy, and zero em-dash rules
CNAME                          # Root custom domain record (klemcad.com)
.github/workflows/pages.yml    # Official GitHub Pages Actions deploy workflow (push + daily schedule)
blog/
  AGENTS.md                    # Blog-specific rules (cleanroom emphasis, explainers, Neon High review)
  ideas.md                     # Editorial backlog of blog post ideas
  posts/                       # Source Markdown posts (YYYY-MM-DD-<slug>.md)
license-worker/                # Stateless npx-managed Cloudflare Worker (Stripe Checkout + klemcad.lic)
scripts/
  build-blog.py                # Zero-dependency static blog generator with future-dated post filtering
  provision-licensing.sh       # 1-command idempotent Cloudflare/Stripe/Resend provisioner
public/
  CNAME                        # Published custom domain record (preserved on deploy)
  index.html                   # Primary SEO-optimized landing page
  404.html                     # Branded 404 fallback page (noindex)
  blog/                        # Generated blog hub, posts, RSS feed, and blog.css
  styles.css                   # Self-contained modern CSS (light/dark, responsive)
  site.js                      # Tiny progressive-enhancement responsive navbar script
  favicon.svg                  # DIN-rail "K" vector favicon
  robots.txt                   # Search engine crawl rules + sitemap pointer
  sitemap.xml                  # Canonical XML sitemap (auto-updated with published blog posts)
```

## Blog Publishing & Scheduled Future-Dated Posts (`klemcad.com/blog`)

Blog source posts live in `blog/posts/YYYY-MM-DD-<slug>.md` with frontmatter including `date: YYYY-MM-DD`. See `blog/AGENTS.md` for mandatory editorial, cleanroom, explainer-image, and factual review rules.

Generate and verify published posts locally (only posts with `date <= today UTC` and `draft: false` are written into `public/blog/` and `public/sitemap.xml`):

```sh
python3 scripts/build-blog.py --verify
```

Preview future-dated posts locally without waiting for their publish date (or simulate a specific date):

```sh
python3 scripts/build-blog.py --include-future
python3 scripts/build-blog.py --as-of 2027-01-15 --verify
```

`.github/workflows/pages.yml` runs `python3 scripts/build-blog.py --verify` automatically on every push to `main` and once per day on a `0 13 * * *` (13:00 UTC) cron schedule, so future-dated posts go live automatically on their scheduled date with zero manual deploys.

## GitHub Pages + Cloudflare DNS Setup (`klemcad.com`)

> Note: Check the Git remote before pushing (`git remote -v`). Rename or point `origin` to your dedicated `klemcad-landing` GitHub repository if needed.

1. **GitHub Repository Settings, Pages**
   - Source: **GitHub Actions** (uses `.github/workflows/pages.yml`).
   - Custom domain: `klemcad.com`.
   - Enable **Enforce HTTPS** once DNS validates.

2. **Cloudflare DNS Records** (zone: `klemcad.com`):

   | Type | Name | Target / Value | Proxy |
   | --- | --- | --- | --- |
   | `A` | `@` | `185.199.108.153` | DNS only (grey cloud) during cert issuance |
   | `A` | `@` | `185.199.109.153` | DNS only |
   | `A` | `@` | `185.199.110.153` | DNS only |
   | `A` | `@` | `185.199.111.153` | DNS only |
   | `AAAA` | `@` | `2606:50c0:8000::153` | DNS only |
   | `AAAA` | `@` | `2606:50c0:8001::153` | DNS only |
   | `AAAA` | `@` | `2606:50c0:8002::153` | DNS only |
   | `AAAA` | `@` | `2606:50c0:8003::153` | DNS only |
   | `CNAME` | `www` | `<owner>.github.io` | DNS only (or Proxied after HTTPS active) |

3. **Cloudflare SSL/TLS**
   - Mode: **Full (strict)** once GitHub Pages issues the TLS certificate.
   - Optional: enable **Always Use HTTPS** and a redirect rule `www.klemcad.com/*` to `https://klemcad.com/$1` (`301`).

## Automated Playwright E2E Screenshot Recapture & Provenance

All live UI captures on `/` and `/tutorial/` are generated directly from the compiled `ecad-web` + `ecad-worker` binaries and real fixtures via Playwright, resized to `1600x1000` (16:10 2x retina), encoded to WebP + PNG, and tracked in `scripts/screenshots-manifest.json` (plus inline `<!-- E2E_SOURCE: ... -->` comments above every `<picture>` element).

Recapture all landing and tutorial screenshots standalone:

```sh
./scripts/recapture-screenshots.sh
```

Or recapture them automatically at the end of the parent repository's E2E run via environment variable:

```sh
cd ..
CAPTURE_LANDING_SCREENSHOTS=1 make e2e
```

(`UPDATE_LANDING_SCREENSHOTS=1 make e2e` is also accepted as an alias.)

## Stateless Licensing Worker (`license-worker/`)

`license-worker/` is an `npx`-managed Cloudflare Worker (zero runtime dependencies, no `npm install` required) that powers Stripe Checkout, deterministic Ed25519 `klemcad.lic` (`KLC1.<payload>.<sig>`) minting, Resend email delivery, and CASL-compliant `/subscribe` handling on `license.klemcad.com` (and `license-test.klemcad.com` for `--env test`).

Run unit tests locally:

```sh
cd license-worker && npm test
```

Run a dry-run provision check (validates Ed25519 signing keypair and Wrangler bundle via `npx --yes wrangler@^4`):

```sh
./scripts/provision-licensing.sh --dry-run
```

Provision and deploy to staging (`sk_test_...`) or production (`sk_live_...`):

```sh
export CLOUDFLARE_API_TOKEN="..."
export STRIPE_SECRET_KEY="sk_test_..." # or sk_live_...
export RESEND_API_KEY="re_..."         # optional
./scripts/provision-licensing.sh
```
