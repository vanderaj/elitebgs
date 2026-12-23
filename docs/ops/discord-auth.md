# Discord login and the first administrator

Elite BGS has no passwords. Users sign in with Discord (OAuth2, `identify` scope only: Elite BGS gets the Discord user ID, username and avatar, never an email address or guild list). This page covers setting that up for development and production, giving a new installation its first administrator, and the optional `guild_bot`.

## How login works

1. The browser goes to `/auth/discord`. The backend redirects it to Discord with a random `state`, which it also keeps in the browser's session.
2. The user approves, and Discord redirects back to `<site>/auth/discord/callback` with a code and the same `state`. A callback whose `state` doesn't match the session's is refused, so another site can't complete a login in the visitor's browser. The code and state are redacted from the access log.
3. The backend exchanges the code using `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`, and creates or updates the user in the `users` table. A new user gets access `NORMAL`.
4. The session is stored in PostgreSQL (the `sessions` table). The browser keeps only a signed cookie, `EliteBGS`, signed with `SESSION_SECRET`. It lasts 7 days, is `HttpOnly` and `SameSite=Lax`, and is `Secure` whenever the request arrived over HTTPS.

The user record is reloaded on every request, so a change to someone's access takes effect on their next page load, without them logging in again.

Access levels (`access` on the user record):

| Level | Can |
|---|---|
| `NORMAL` | Log in, monitor factions/systems/stations, delete their own account |
| `ADMIN` | Everything above, plus the Admin page: find users, change their access, delete accounts |
| `BANNED` | Nothing except deleting their own account |

## Development

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application for development only (for example `elitebgs-dev`). Keep it separate from production, so a leaked dev secret can't be used against the live site.
2. Under **OAuth2 → Redirects**, add exactly:

   ```text
   http://localhost:3010/auth/discord/callback
   ```

3. Under **OAuth2**, copy the client ID, then reset and copy the client secret.
4. In the root `.env` (never committed, `chmod 600`):

   ```sh
   DISCORD_CLIENT_ID=<client id>
   DISCORD_CLIENT_SECRET=<client secret>
   SESSION_SECRET=<openssl rand -base64 48>
   ```

5. Start the stack (`npm run start:dev`, `npm start --prefix dev_proxy`) and browse **http://localhost:3010**. The backend sends Discord the callback `<PUBLIC_URL>/auth/discord/callback`, and `PUBLIC_URL` defaults to `http://localhost:3010` in development, so log in through the dev proxy, not the Vite port.

If Discord shows "Invalid OAuth2 redirect_uri", the redirect in the portal doesn't match the one above character for character.

## Production

1. Create a **separate** Discord application for production (for example `elitebgs`). Fill in its name, icon, and terms-of-service and privacy-policy URLs (`https://<domain>/about/termsandconditions`, `https://<domain>/about/privacypolicy`, with the site's path after the domain if it has one): users see them on the Discord consent screen.
2. Add the redirect:

   ```text
   https://<domain>/auth/discord/callback
   ```

   or, when the site is served under a path of a shared domain ([deploy.md](deploy.md#sharing-a-domain)):

   ```text
   https://<domain>/elitebgs/auth/discord/callback
   ```

3. Set `PUBLIC_URL` for the backend to the site's address: scheme and host, for example `https://bgs.example.org`, plus the path if the site has one (`https://example.org/elitebgs`). The backend refuses to start in production without it, or with a URL that isn't `https://` or that has a query string. It builds the callback above from it, so the two must match exactly. The API docs page (`/api/ebgs/v6/docs`) also uses it as the server for "Try it out".
4. Put `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `SESSION_SECRET` in the backend's credentials file, `/etc/elitebgs/credentials/backend.env` (see [deploy.md](deploy.md)), not in a `.env` in the checkout. Generate `SESSION_SECRET` fresh for production; never reuse the development one.
5. Serve the site over HTTPS through a reverse proxy on the same host, and leave `TRUST_PROXY=loopback` (or set it to the proxy's address). The proxy must send `X-Forwarded-Proto`, so the backend knows the request was HTTPS and marks the cookie `Secure`. Never set `TRUST_PROXY=true` while the backend port is reachable directly.

Rotating secrets:

- **Client secret:** reset it in the portal, update the credential, restart the backend. Existing sessions keep working.
- **`SESSION_SECRET`:** update the credential and restart. Every existing session becomes invalid, so everyone has to log in again. Do this at once if the secret may have leaked.

## The first administrator

Nobody is an administrator on a new installation, and the website can't create one: the Admin page needs an administrator to use it. Promote the first one directly in the database:

1. The person logs in to the site once with Discord. This creates their user record.
2. Find their record. Look it up by Discord username, or by their numeric Discord user ID (Discord → Settings → Advanced → Developer Mode, then right-click the user → Copy User ID):

   ```sql
   -- psql, connected to the elite_bgs database (on the host: sudo -u elitebgs psql elite_bgs)
   SELECT id, username, access FROM users WHERE username = 'their-discord-name';
   ```

3. Promote them, matching on the Discord ID (`id`), which is unique and never changes, unlike a username:

   ```sql
   UPDATE users SET access = 'ADMIN' WHERE id = '123456789012345678';
   ```

   It should report `UPDATE 1`. `UPDATE 0` means they haven't logged in yet, or the ID is wrong.

4. They reload the site. An Administration button appears in the top bar (and in the account menu on narrow screens).

From then on, give and take away access on the Admin page instead of in the database. Its Health tab shows whether each service is up, with the EDDN listener's queue and the messages it has turned away. Keep at least two administrators, so one can fix the other's account. If every administrator is locked out, repeat the steps above.

On the development stack, connect as the superuser from `.env`:

```sh
docker compose -f dev/compose.yaml --env-file .env exec postgres \
  sh -c 'psql -U "$POSTGRES_USER" elite_bgs'
```

To take away administrator access the same way, set `access` back to `'NORMAL'`.

## Optional: guild_bot

`guild_bot` gives members who join your Discord server a role, and tells your administrators about new sign-ups and joins. Login works without it.

1. In the production application (or a separate one), open **Bot**, reset and copy the token, and turn on the **Server Members Intent** (privileged; the bot needs it to see joins).
2. Invite the bot to your server with the `bot` scope and the **Manage Roles** permission. Its role must be above the role it hands out.
3. Set `DISCORD_BOT_TOKEN` and `GUILD_BOT_SECRET` (`openssl rand -hex 32`) for `guild_bot`. For the backend, set `GUILD_BOT_ENABLED=true`, `GUILD_BOT_URL` (for example `http://127.0.0.1:4015`) and the same `GUILD_BOT_SECRET`.
4. Fill in `guild_id`, `admin_channel_id` and `user_role_id` in the `configs` row (Developer Mode → Copy Server ID / Channel ID / Role ID):

   ```sql
   UPDATE configs SET guild_id = '…', admin_channel_id = '…', user_role_id = '…';
   ```

The bot only acts in the guild named by `guild_id`, and posts only to `admin_channel_id`.
