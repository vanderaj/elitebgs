# Runtime and database versions

The versions Elite BGS runs on, for development, CI and a new production host (Debian 13).
Checked 2026-12-20. Update this file when a version moves.

| Component | Version | Dev and CI | Production host (Debian 13) |
| --- | --- | --- | --- |
| Node.js | 26 (current LTS) | `.node-version` in each package (fnm locally, `node-version-file` in CI) | NodeSource or the official tarball, pinned to 26 (Debian's package lags) |
| MongoDB | 9.0 (current long-term support release) | `mongo:9.0` in `dev/compose.yaml`, a single-node replica set | MongoDB's apt repo, `trixie/mongodb-org/9.0`, run as a replica set (the listener writes in transactions) |
| Redis | 8.x (8.12 when checked) | `redis:8` in `dev/compose.yaml` | Redis's own apt repo, or Debian's package if it is 8.x. Valkey 8+ also works with `@redis/client` but isn't tested |

## Drivers

- MongoDB Node.js driver 7.9 (through Mongoose 9, and directly in the backend). Driver 7.3 and later speak MongoDB 9.0's wire protocol.
- `@redis/client` 6 in the backend.

## Held back on purpose

- The backend's own `mongodb` dependency stays on the minor Mongoose pins (`~7.9`): the session store shares Mongoose's client, and two driver copies would not mix.
- TypeScript stays on 5.9: `typescript-eslint` accepts only `<6.1` and `openapi-typescript` only `^5`. TypeScript 7, the native compiler, also needs `vue-tsc` to support it.

## Upgrading an existing MongoDB

Upgrade one major release at a time: 7.0 → 8.0 → 9.0 (the 8.1–8.3 rapid releases are not steps). At each step:

1. Back up: `mongodump --gzip --archive=<file>`.
2. Check the feature compatibility version is the current release, e.g. `8.0` before moving to 9.0:
   `db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })`
3. Start the new binary on the same data.
4. Run the tests or a smoke check, then raise the feature compatibility version:
   `db.adminCommand({ setFeatureCompatibilityVersion: '9.0', confirm: true })`

None of MongoDB 9.0's compatibility changes affect Elite BGS: it uses no server-side JavaScript, `$group` accumulators with empty names, change streams or 2dsphere indexes. The dev database went from 8.0 to 9.0 this way, and every package's tests pass on 9.0.

A new installation needs none of this: start on 9.0 and seed it (`tick_listener` loads the full tick history on first start).
