# Jay's Free Online Portfolio Templates

Build and host online portfolios and CVs for lots of people from one server.
Each person signs up, fills in a form with a live preview, picks a theme, and
gets their own page at `/u/their-name/`.

Free and open source under the [MIT licence](LICENSE). Run your own copy, or
use the hosted version from [Beastlys Studios](https://beastlys.net).

![The editor, with template and theme tiles](docs/editor.png)

![The Control Room template](docs/control-room.png)

## Features

- **Accounts for many people.** Public sign-up with owner approval, or sign-ups turned off.
- **Paid hosting built in.** The owner sets a "paid until" date per account. A site is public only while it's approved and paid up, and goes offline by itself when the date passes. The content is kept.
- **Form editor with live preview.** A modern, card-based editor that matches the home page, with a section menu (side rail on wide screens, chips on phones), picture tiles for choosing a template and colour swatch tiles for themes. Desktop and mobile preview. Nothing goes public until you save.
- **Two page templates:**
  - **Classic**: an editorial layout with six themes (Ledger, Nova, Prism, Monochrome, Ember, Steel), font choices, top or sidebar navigation and background effects. Visitors can switch between light and dark mode.
  - **Control Room**: a network status board based on [jaypee.nibela.cc](https://jaypee.nibela.cc), with a featured flow diagram, grouped skill strips, project categories and experience grouped by category. Follows the visitor's light or dark setting. See [examples/control-room-jaymar.json](examples/control-room-jaymar.json) for sample content.
- **Sections:** about, photo, skills (text or bars), projects with images or video, testimonials, work history, education, a downloadable CV PDF, custom sections and contact links.
- **CV autofill.** Upload a PDF CV to fill in a first draft.
- **Static export.** Download your site as a zip that runs on any static host, or straight from your computer.
- **Self-hosted fonts.** No requests to Google Fonts or other CDNs.
- **Accessible:** checked with axe-core against WCAG 2.2 AA in light and dark mode, keyboard-friendly, labelled controls.

## Security

Many people share one site, so one person's page must never be able to attack
another's account. The main protections:

- Passwords hashed with scrypt; sessions in HttpOnly, SameSite cookies; login rate limits.
- Optional two-factor login (TOTP) for the owner.
- Content Security Policy with a fresh nonce on every page, so text in someone's portfolio can't run as a script.
- Every save is cleaned on the server: only `http(s)` and `mailto` links, media only from the person's own upload folder, fixed choices for themes and layouts.
- Uploads go into a folder per person, with allowed file types only (no SVG), a size limit per file and a storage quota per person.
- Cross-site POST requests are refused.

`npm test` runs an end-to-end check of sign-up, approval, payment dates, uploads and these protections.

## Quick start

```bash
npm install
cp .env.example .env    # set ADMIN_USERNAME and ADMIN_PASSWORD
npm start
```

Open `http://localhost:3000`. Log in at `/admin` with the owner account from
`.env`. Customer accounts are managed at `/admin/accounts`.

## Settings

All settings are environment variables. See [.env.example](.env.example) for the full list.

| Setting | What it does |
|---|---|
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Create the owner account on first start |
| `ADMIN_RESET=true` | Reset the owner password from `ADMIN_PASSWORD` on the next start |
| `ADMIN_TOTP_SECRET` | Turns on two-factor login for the owner (`node scripts/generate-2fa-secret.js`) |
| `SIGNUPS` | `approval` (default) or `closed` |
| `SERVICE_NAME`, `HOST_NAME`, `HOST_URL` | Branding on the home page |
| `PRICE_NOTE`, `CONTACT_EMAIL` | Shown to visitors and customers |
| `HOME_PAGE=owner` | Show the owner's portfolio at `/` instead of the service home page |
| `MAX_UPLOAD_MB`, `USER_QUOTA_MB` | Upload limits (0 = no limit) |
| `DATA_DIR`, `UPLOADS_DIR` | Where accounts, content and uploads are stored (default `data/` and `public/uploads/`) |

## Running a paid service

1. A customer signs up and builds their site. Their page stays private.
2. They pay you however you like (your shop, Stripe, GCash, bank transfer).
3. In **Accounts**, click **Approve**, then **+1 Month** or **+1 Year** (or pick a date).
4. Their site is live at `/u/their-name/` until that date. Renew by adding more time.

You can also suspend accounts, reset passwords (you get a one-time temporary
password to pass on) and delete accounts.

## Hosting

Needs Node.js 18+ and a writable disk. Accounts live in `data/`, uploads in
`public/uploads/`; back up both.

**Jexpanel / Pterodactyl (Node.js egg):**

1. Point the server's Git repo at this repository, or upload the files.
2. The egg runs `npm install` and starts `index.js`, which runs `server.js`. The port comes from `SERVER_PORT` automatically.
3. Put the settings in a `.env` file in the server's root folder, at least `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
4. Proxy your domain to the server's allocation with nginx, and get a certificate with `certbot --nginx -d your.domain`.

**Docker:**

```bash
docker build -t portfolio-templates .
docker run -p 3000:3000 -e ADMIN_USERNAME=you -e ADMIN_PASSWORD='a-long-password' \
  -v pf-data:/app/data -v pf-uploads:/app/public/uploads portfolio-templates
```

**Render, Railway, Fly.io:** start command `npm start`, and attach a persistent disk for `data/` and `public/uploads/`.
Serverless hosts (Netlify, Vercel) can't run the editor, but they can host a static export.

## Upgrading from the single-site version

Keep a copy of `data/content.json` and `public/uploads/` before updating. On
the first start, the owner account is created from `ADMIN_USERNAME` and
`ADMIN_PASSWORD`, the old `data/content.json` becomes the owner's site
(renamed to `content.json.migrated`), and the old uploads move into the
owner's upload folder. Set `HOME_PAGE=owner` to keep showing your own
portfolio at `/`.

## Files

| Path | What it's for |
|---|---|
| `server.js` | Routes, sign-in, editor API, uploads, export |
| `lib/accounts.js` | Accounts, password hashing, site status, storage |
| `lib/sanitize.js` | Cleans content before it's saved |
| `lib/resumeParser.js` | CV PDF autofill |
| `public/` | Classic template, home page and fonts |
| `public/templates/control-room/` | Control Room template |
| `admin/` | Log-in, sign-up, editor and Accounts pages |
| `templates/default-content.json` | Starter content for new accounts |
| `test/smoke.js` | End-to-end test (`npm test`) |

## Contributing

Issues and pull requests are welcome.

- **New theme for Classic:** a `[data-portfolio-theme="name"]` block in `public/style.css`, plus an option in `admin/panel.html` and the `theme` list in `lib/sanitize.js`.
- **New page template:** a folder in `public/templates/<name>/` with a `page.html` that loads a script rendering `window.__PORTFOLIO_CONTENT__` (and listening for `portfolio-preview` messages for the live preview). Then add it to `TEMPLATES` in `server.js`, the `template` list in `lib/sanitize.js` and the Page template option in `admin/panel.html`. Escape every value from the content, as `public/templates/control-room/cr.js` does.

Made by [Jaymar Alebin](https://jaypee.nibela.cc).
