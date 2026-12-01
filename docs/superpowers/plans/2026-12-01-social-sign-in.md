# Google and GitHub sign-in implementation plan

> Execute inline with the executing-plans skill. Continue the existing branch and PR #37.

**Goal:** Add a working, configurable browser sign-in evaluation screen for Google and GitHub.

**Architecture:** Supabase handles provider credentials and PKCE. Each attempt owns an isolated, memory-only SDK client. The screen reports a verified identity; it cannot open shopping data or grant household membership. This is the next integration slice, not completion of account protection.

**Spec:** Product behavior section 8 and sign-in-provider-assessment.md. Supabase is an implementation choice for evaluation, not a paid hosting commitment.

**Constraints:** No secrets in the bundle. Native development build required. No durable sessions until protected persistence is implemented. No email-based local linking. Keep the existing fixture app available for offline testing. Provider registration and live acceptance tests need external configuration.

**Review focus:** Wrong callbacks; duplicate taps; cancellation during exchange; provider errors leaking tokens; stale results after leaving the screen.

## Tasks

- [x] Add failing flow tests for success, cancellation, invalid/duplicate callbacks, overlapping requests, late results, and errors. Implement a provider-independent controller with an isolated attempt per login and sanitized user-facing failures.
- [x] Add Supabase PKCE adapter and native browser bridge. Test against the real SDK with a fake HTTP server boundary, including the code verifier and identity validation. Pin dependencies; add public configuration example and ignore local environment files.
- [x] Add a development-only sign-in screen and entry link. Test disabled/busy states and cleanup. Document native build/provider setup and the limits of this evaluation slice.
- [x] Run full tests and typecheck, obtain a fresh review, fix important findings, then commit and update PR #37 and the local handover. Keep issues #5 and #6 open pending the remaining work.

## Verification record

1 December 2026: new flow, adapter and screen suites first failed because the implementations were absent, then passed. A crypto-support regression demonstrated the SDK's plain-challenge fallback and now passes with an explicit secure-crypto check. Two review findings (duplicate taps and retained identity after navigation) were reproduced with failing tests and fixed. An additional late-exchange/navigation test passes. Full suite: 76 tests; TypeScript: pass. Android production and development JavaScript exports: pass. Native APK builds and live provider login: not run, external configuration remains necessary.

Final review found no other concrete issues. Review boundaries accepted: live OAuth/browser return and server revocation still require configured device tests; saved sessions, shopping-account binding and household permissions remain separate unfinished work. Consequently this PR is a development evaluation, not production sign-in readiness. Published in PR #37; no merge performed.
