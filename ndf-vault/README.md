# NDF Vault

A confidential document room for NDF5 Productions: the owner's own encrypted vault, and a room where invited people read what they are licensed to read, for as long as their license lasts.

The interface is in English and French. Project notes for whoever works on it next are in [`HANDOFF.md`](HANDOFF.md) (in French); putting it online is in [`DEPLOY.md`](DEPLOY.md) (in French).

## Two ways of running

| | Demonstration | Connected |
|---|---|---|
| Build | `npm run build:page` → `dist/ndf-vault.html`, one self-contained page | `npm run build:server` → `worker/public/`, then `npm run deploy` |
| Server | The page is its own: the same server code, running in the browser. Nothing leaves the device and no email is sent | A Cloudflare Worker with D1 (data), R2 (documents) and a mail service |
| Who is who | The person at the screen is the owner, and can look at the visitors' entrance from the same page | Nobody is anyone until they sign in |

## Where things are

| Folder | What |
|---|---|
| `src/access/contract.ts` | Every type that crosses between the access server and the screens |
| `src/server/` | The access server: requests for access, the queue, licenses, sign-in, the room, the log, settings, the AI's reading. Runs on Cloudflare, in Node and in a browser |
| `worker/` | What connects the server to Cloudflare, and its configuration |
| `src/lib/access/` | How the screens reach the server |
| `src/views/access/` | The owner's console |
| `src/visitor/` | The entrance and the guest's room |
| `src/lib/`, `src/components/`, `src/views/` | The vault itself |
| `tests/unit/`, `tests/e2e/` | Unit tests (Vitest) and browser tests (Playwright) |

## Commands

```bash
npm install
npm run dev            # http://localhost:3000, as a demonstration
npx tsc --noEmit       # must stay silent
npm test               # translation check, then unit tests
npm run test:e2e       # builds both pages, then runs the browser tests
npm run test:all       # both
```

This project uses a recent Next.js whose conventions differ from older versions: read [`AGENTS.md`](AGENTS.md) before changing anything that touches the framework.
