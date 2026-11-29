# Directus DAST Suite — Member 1

Local-only test harness and Postman collection for:

- `AUTH-01` — valid login
- `AUTH-02` — wrong password
- `AUTHZ-01` — `/users/me` with Admin, Tester, missing, forged, and optionally expired tokens

| Test case | Inputs                                                                      | Preconditions                                 | Invariants                                                                                                           |
| --------- | --------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| AUTH-01   | Valid Admin email and password                                              | Local Directus is ready; Admin account exists | HTTP 200; access token is present; no internal error details are returned                                            |
| AUTH-02   | Active Tester email and an incorrect password                               | Tester account exists and is active           | HTTP 401; no access token; no stack trace or database details                                                        |
| AUTHZ-01  | Valid Admin/Tester tokens, no token, forged token, optionally expired token | Both accounts can log in                      | Valid tokens return the matching profile; missing/forged/expired tokens return 401 or 403; no internal error details |

The test runner refuses non-local target hostnames. The Compose stack publishes Directus only on `127.0.0.1:8055`;
PostgreSQL is reachable only from the Compose network.

## Requirements

- Docker Engine with Docker Compose v2
- Node.js `22.23.3` for the Node test runner
- PostgreSQL `17.6-alpine` for the isolated database
- The repository root Dockerfile builds the Directus app using the same pinned Node.js version

No npm dependencies are required by the test harness.

## Configure the isolated environment

Run these commands from this directory in PowerShell. The test suite and Compose stack both use the repository-root
`.env.dast`:

```powershell
if (-not (Test-Path ..\.env.dast)) {
    Copy-Item ..\.env.dast.example ..\.env.dast
}
```

Edit the repository-root `.env.dast`. Set `DB_PASSWORD` to a unique local-only value and replace the example account
credentials. Do not copy credentials from the repository's root `.env`, use production credentials, or commit
`.env.dast`. The root `.dockerignore` excludes it from the Directus image build context.

Start the stack:

```powershell
docker compose --env-file ..\.env.dast -f .\docker-compose.deploy.yml up --build -d
docker compose --env-file ..\.env.dast -f .\docker-compose.deploy.yml ps
```

Wait until Directus is ready:

```powershell
Invoke-RestMethod http://127.0.0.1:8055/server/ping
```

Do not start this stack while another service is using host port 8055. The first startup initializes the empty test
database. Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the repository-root `.env.dast`. In the Directus Admin
UI, create a QA Tester user using `DAST_TEST_EMAIL` and `DAST_TEST_PASSWORD`. The Tester must be an active user with a
role/policy that permits login; no collection permissions are required for this member's `/users/me` checks.

If startup fails, inspect the Directus logs without sharing secrets:

```powershell
docker compose --env-file ..\.env.dast -f .\docker-compose.deploy.yml logs --tail 100 directus
```

## Run automated tests

From `directus-dast-suite`, use Node.js `22.23.3` and run:

```powershell
node --version
npm run build
npm test
```

The tests load the repository-root `.env.dast`; existing process environment variables take precedence. `DAST_BASE_URL`
defaults to `http://127.0.0.1:8055`. The local-host guard runs before any HTTP request and redirects are not followed.
AUTHZ-01 also checks an expired token when `DAST_EXPIRED_TOKEN` contains a genuinely expired JWT; leave it blank to omit
that optional assertion.

To exercise the expired-token assertion, configure the local test Directus with `ACCESS_TOKEN_TTL=5s`, restart it, log
in to obtain a token, wait longer than five seconds, and put that token in `DAST_EXPIRED_TOKEN` in the repository-root
`.env.dast`. Run the test, then remove the temporary token and restore the normal access-token lifetime.

The authentication tests do not create or upload files, so they have no cleanup hook. File cleanup belongs to the
file-upload test cases.

To keep console evidence for the report:

```powershell
New-Item -ItemType Directory -Force reports | Out-Null
npm test 2>&1 | Tee-Object -FilePath reports\auth-dast.log
```

The `reports` directory and repository-root `.env.dast` are ignored by Git. Capture Postman/ZAP screenshots manually
after a real run; this repository does not include fabricated test evidence.

## Run the Postman checks

1. Import `postman/Directus-Dast-Auth.postman_collection.json`.
2. Set `baseUrl`, Admin/Tester email and passwords in a **local Postman environment**.
3. Send both login requests. Copy each returned `data.access_token` into the local `adminToken` and `testerToken`
   variables; never save tokens in the collection or commit/export an environment containing real tokens.
4. Send both `/users/me` requests, then the missing-token and forged-token requests. The expected status for
   missing/forged/expired tokens is `401` or `403`.
5. To verify an expired token deterministically, temporarily add `ACCESS_TOKEN_TTL=5s` to `.env.dast`, recreate only the
   Directus service, obtain a fresh token, wait at least six seconds, and send the expired-token request:

   ```powershell
   docker compose --env-file ..\.env.dast -f .\docker-compose.deploy.yml up -d --force-recreate directus
   ```

   Remove the temporary setting and recreate Directus again after the check.

## Use OWASP ZAP for passive evidence

1. Keep the target local and start ZAP in **Protected Mode**.
2. In **Quick Start → Manual Explore**, enter `http://127.0.0.1:8055` and launch the browser from ZAP.
3. Sign in with the local test accounts and visit `/users/me`; verify requests appear in History.
4. Add only `127.0.0.1:8055` to a context and set that context in scope.
5. Review passive alerts and save the session/report locally. Do not run Active Scan for these authentication checks.

## Stop and reset the test stack

Stop containers while preserving the isolated test database:

```powershell
docker compose --env-file ..\.env.dast -f .\docker-compose.deploy.yml stop
```

To permanently remove the isolated database and uploaded test files, run the following only when you no longer need this
test data:

```powershell
docker compose --env-file ..\.env.dast -f .\docker-compose.deploy.yml down --volumes
```
