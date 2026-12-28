# NDF Visits: connect the counter to Cloudflare

The counter answers at **www.ndf5.com/visits/**. It runs on the Cloudflare account that already runs the Vault, apart from it: its own Worker and its own database. Nothing secret is in this folder, because this repository is public.

Menu names can change a little in Cloudflare. If one is missing, look for the closest name.

## Without a terminal (about 10 clicks)

1. **Create the database.** In dash.cloudflare.com, open **D1 SQL database** and choose **Create Database**. Name it `ndf-visits`. The counter creates its own tables.
2. **Create the Worker.** Open **Workers & Pages**, choose **Create application**, then **Start with Hello World!**. Name it `ndf-visits` and deploy it.
3. **Add the database to it.** In the Worker, open **Bindings**, choose **Add binding**, then **D1 database**. Variable name: `DB`. Database: `ndf-visits`.
4. **Choose your password.** In the Worker, open **Settings**, then **Variables and Secrets**. Add one of type **Secret**, named `OWNER_PASSWORD`, with a password of 14 characters or more that you use nowhere else. Deploy.
5. **Paste the code.** Choose **Edit code**, delete what is there, paste the whole content of `worker.js` from this folder, and deploy.
6. **Give it its address.** In the Worker, open **Settings**, then **Domains & Routes**, then **Add**, then **Route**. Zone: `ndf5.com`. Route: `www.ndf5.com/visits*`.
7. **Check.** Open https://www.ndf5.com/visits/ and sign in. If something is missing, the page says what.

The counting starts when the website's new version is published: the pages then report to this address.

## From a terminal

```bash
cd ndf-visits
npx wrangler login
npx wrangler d1 create ndf-visits            # copy the id it prints into wrangler.jsonc
npx wrangler deploy
npx wrangler secret put OWNER_PASSWORD
```

## Good to know

- **Forgotten password:** give `OWNER_PASSWORD` a new value (step 4). Every remembered device is signed out.
- **Free plan:** Cloudflare allows 100,000 rows written a day for the whole account, the Vault included. The counter stops by itself at 15,000 events a day, so that it can never block the Vault.
- **What is recorded** is described to visitors in `legal/Cookie-Policy.html`, sections 3 and 4. If the counter changes, change these sections too, in both languages.
- **A name is recorded only after the person accepts.** The server checks this itself (`accepted` in `worker.js`). Keep it that way: Québec's law asks for it.
