# HMS-010 regression tests

Apply the HMS-008 room-payment patch before running this suite. The tests use synthetic fixtures and listen on temporary loopback ports. They need no Clerk secrets, database connection, or payment provider.

## Run from the HMS project root

Use Node.js 22. Install the frontend and backend dependencies first if you have a fresh checkout.

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
npm.cmd ci --prefix qa
npm.cmd --prefix qa exec -- playwright install chromium
npm.cmd --prefix qa test
```

You can run each layer using `npm.cmd --prefix qa run test:unit`, `test:api`, or `test:browser`. Set `HMS_TEST_CHROMIUM_PATH` to an existing compatible Chromium executable if you manage Chromium yourself.

| Suite | What it verifies |
|---|---|
| Unit | Retry-key format, same-payload replay, changed-payload rejection, and storage failures |
| API | Both Express `/me` routes with fixture Clerk identities and database account rows |
| Browser | The actual Collect Payment dialog opens and reopens, and the app reuses the amount and key after a simulated network failure |

## CI

The workflow runs on push and pull request when the files are in a GitHub repository with Actions enabled. It fails on a test failure and uploads the TAP report. The workflow was prepared locally and awaits its first GitHub run.

The browser test uses a simulated response. Live Clerk sign-in, MariaDB transaction replay, and Booking Desk submission are outside this suite.
