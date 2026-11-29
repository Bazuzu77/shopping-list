# Try the first offline shopping screen

This is a development version for synthetic test accounts. You can add products, edit requested amounts, buy the remaining amount or a manual amount, and undo purchases. Work is saved on the device. Sharing and real sign-in are not connected yet.

## Run it

Use Node 24 and pnpm 11.25.0. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --dir apps/mobile test:unit
pnpm --dir apps/mobile typecheck
pnpm --dir apps/mobile exec expo start --android
```

An Android emulator or connected Android device is needed for that last command. You can also open the development server in a compatible Expo Go installation. The pinned versions are Expo 58.1.0, React 19.3.0, React Native 0.88.1 and Expo SQLite 58.0.18. They follow the Expo SDK 58 template and its bundled-module versions.

The screen clearly labels account **alpha** or **beta**. Switching accounts opens a separate database. These are testing identities, not household membership or authentication. Use only invented data.

## Checks performed on Android

Checked on 2026-11-28 using an Android 14 / API 34 x86_64 emulator and Expo Go with SDK 58. This does not establish iOS coverage or standalone store-build readiness.

| Check | Observed result |
| --- | --- |
| Add 2 litres of milk, buy 0.5, force-stop Expo Go, reopen | 1.5 litres remained; both changes were still queued |
| Buy remaining | Milk moved into Purchased with 2 litres bought |
| Add milk again using the saved product | A new 1-litre request started with nothing bought |
| Undo the old 0.5-litre purchase | The old request reopened with 0.5 remaining; the new 1-litre request was unchanged |
| Switch to beta | Empty list, zero pending changes and its own collapsed Purchased preference |
| Enter 1.5 cartons | Whole-number validation appeared; submission saved nothing |
| Enter 0.0004 litres | The app asked for a larger amount or smaller unit instead of silently saving zero |
| Edit the new request from 1 to 3 litres | The new request showed 3 remaining; the earlier request was unchanged |
| Save and reopen reverse-sorting test IDs | Rows kept their addition order |
| Launch with `--no-dev --minify` | Only “Setup unavailable” appeared; a direct link to `/dev/storage-checks` showed “Development checks unavailable” |

The **Run phone storage checks** link runs real Expo SQLite transactions in separate test databases. It checks reopen persistence, addition order, repeat migrations, exact amounts, identical retries, conflicting retry rejection, account separation, account binding, and rollback after either write in a save. All five groups passed on Android after the final code changes. All 27 host tests and TypeScript checks passed; dependency peer checks reported no problems. The host storage test runs the same assertions against Node's real SQLite engine; it is additional evidence, not a substitute for the Android run.

The production-mode check used Expo Go with development disabled. It verifies the route gates, not a signed standalone release. Initial failing storage assertions ran in the shared host suite before implementation; the Android checks then ran against the actual phone database.

A separate code review found and prompted fixes for dependency references, the pending count during account switches, and saved row order. Regression tests cover the dependency and ordering fixes; the account switch was checked on Android. The remaining minor notes are recorded below.

To repeat the restart scenario, force-stop Expo Go after the 0.5-litre purchase and reopen the same project. Confirm both the remaining amount and pending count. Reinstalling or clearing Expo Go data deliberately removes these test databases.

## How the code is divided

### Review fixes checked on 2026-11-29

The amount field now stays frozen while saving or waiting to retry. Retrying keeps the original operation and amount. Typing an exact saved-product name now applies its usual unit, just like selecting the product. An explicitly selected unit, including Items, overrides that default for one entry without changing the saved product.

Seven component regression cases cover delayed saves, failed-save retries, exact-name reuse, decimal defaults, explicit overrides before and after name entry, and resetting an override after saving. The tests run the real React screen and domain logic with native views and storage replaced by test doubles. All **34 tests**, TypeScript checks and dependency peer checks pass. The Android checks above remain the 2026-11-28 baseline; these follow-up changes were checked with component tests, not a new device run.

| Location | Purpose |
| --- | --- |
| `apps/mobile/src/domain` | Exact amount parsing, purchase accounting and change dependencies |
| `apps/mobile/src/storage` | Save the visible state and its pending change in one SQLite transaction |
| `apps/mobile/src/dev` | Synthetic accounts, shopping screen and phone storage checks |
| `apps/mobile/src/components` | Amount input and shopping rows |
| `apps/mobile/app` | Routes, with development-only access gates |

Requested and purchased amounts use integer thousandths. For example, 1.235 litres is stored as 1235, avoiding floating-point rounding. A purchase has its own ID, so retrying a save cannot count it twice. Undo cancels that purchase; it does not rewrite the requested amount. A fresh request has a new ID so old purchases cannot fulfil it.

Each save keeps the pending operation and updated list in the same transaction. If either write fails, both roll back. The app retains the operation ID for a retry. The separate committed-state table is intentionally unchanged until a real server exists; queued work is never presented as shared successfully.

## Known boundaries

- No real authentication, protected local storage, server synchronization, invitations, notifications, custom-unit management or release packaging is included.
- Whole-number items/cartons and decimal litres/kg are a small testing selection, not the final shopping-unit catalogue.
- The amount limit of 1,000,000 units is an engineering default awaiting product confirmation.
- Fixture account/household/member/device IDs use readable aliases. User-created products, needs, purchases and operations use UUIDs. Production identity formats will be defined with authentication and the server contract.
- The local sequence establishes order for this one-device version. Client timestamps are omitted because they are not conflict authority; the architecture permits adding them for approximate history later.
- The raw-input quantity bound currently repeats the maximum in whole units. Keep both checks aligned until that small duplication is removed.
- Development storage-check runs create separate test databases. They do not delete shopping data.

Next: real identity and protected local access, followed by server operation acceptance and phone-to-phone catch-up. See the [backlog](../backlog/README.md) and [offline design](../architecture/sync-data-design.md).
