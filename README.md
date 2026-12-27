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
.github/workflows/pages.yml    # Official GitHub Pages Actions deploy workflow
public/
  CNAME                        # Published custom domain record (preserved on deploy)
  index.html                   # Primary SEO-optimized landing page
  404.html                     # Branded 404 fallback page (noindex)
  styles.css                   # Self-contained modern CSS (light/dark, responsive)
  site.js                      # Tiny progressive-enhancement responsive navbar script
  favicon.svg                  # DIN-rail "K" vector favicon
  robots.txt                   # Search engine crawl rules + sitemap pointer
  sitemap.xml                  # Canonical XML sitemap
```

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
