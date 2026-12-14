# Test Google and GitHub sign-in

This development screen opens real provider login through Supabase. It checks the returned identity with Supabase and shows the account email when available. It does not open shopping data, create household membership, or link accounts by comparing emails.

Sessions stay in memory. Leaving the screen clears the session and attempts to revoke it at the service. Restarting the app requires signing in again. This deliberately does not yet satisfy the final product requirement for saved sessions. If the app is killed or the service is unreachable, server revocation cannot be guaranteed; no credentials are saved on this device by this screen.

## Set up the test service

1. Use a Supabase test project. No project or paid subscription was created by this change.
2. Enable Google and GitHub in Authentication → Providers. Follow the [Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) and [GitHub](https://supabase.com/docs/guides/auth/social-sign-in/auth-github) instructions. Their OAuth application callback is the Supabase callback shown in that dashboard. Keep provider client secrets there.
3. In Supabase's redirect allowlist, add exactly `household-shopping-dev://dev/sign-in`.
4. Copy `apps/mobile/.env.example` to `apps/mobile/.env.local`. Set the project HTTPS URL and **publishable** key. These two values are public application configuration. Never put a secret/service-role key or provider secret in an `EXPO_PUBLIC_` variable. Local environment files are ignored by Git.

## Run on a device

Use a native build, because [Expo Go does not support this OAuth callback setup](https://docs.expo.dev/guides/authentication/). The existing Expo Go shopping tests still work; the sign-in buttons explain the build requirement there.

From `apps/mobile`, with Node/pnpm and the Android SDK on PATH:

For exact paths and emulator commands on the current Windows PC, use the [native Android guide](android-native-testing.md).

```powershell
pnpm exec expo run:android
```

Expo generates the Android project and installs the debug build on the emulator. On this Windows machine, use the native guide's build command to avoid long C++ paths. The debug APK, unconfigured screen and cold callback have now been verified locally. For iOS use `pnpm exec expo run:ios` on a Mac, or prepare a signed cloud development build for an iPhone. No cloud build was created here.

Open **Test Google / GitHub sign-in** below the development shopping controls. Complete login and check that the expected email appears. Press **Sign out** before testing the other provider. If no email is shared, the screen still reports a verified account. Browser cookies may remember the provider account; app sign-out does not sign you out of Google/GitHub in the browser.

## Checks before accepting this integration

- Both providers: new and returning accounts; cancellation; denial; retry after a network failure.
- Confirm the browser returns to the same screen on Android and iPhone. Restarting the app during login must require a new attempt.
- Confirm hidden email and differently linked provider accounts behave as configured at Supabase. The app must never merge them itself.
- Confirm sign-out and revoked sessions with the live service.

Automated tests cover callback validation, isolated attempts, late results, duplicate requests, sanitized errors, screen state, and the real SDK's PKCE exchange against a fake HTTP boundary. Live provider registration and device OAuth checks remain outstanding. Issues #5 and #6 remain open for these checks, protected saved sessions, backend account mapping and household authorization.

The SDK uses [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow). Native randomness and SHA-256 come from Expo Crypto; the app refuses to fall back to a plain challenge. Google requests identity scopes; GitHub requests profile/email scopes, never repository access.
