# Local Android sign-in testing

User selected local preparation before creating a Supabase project.

Use the existing emulator and Android SDK. Give the development app its own package identifier (`com.bazuzu77.shoppinglist.dev`), generate the native project, build/install a debug APK, and run it with Metro. No hosted resources or OAuth registration.

- [x] Build and install the native Android app.
- [x] Check the shopping screen and unconfigured sign-in screen in the emulator.
- [x] Check a cold callback does not sign in or expose credentials.
- [x] Record exact machine commands, artifacts, results and remaining live-provider checks; publish a small PR.

Generated native projects and build output stay ignored. This is a local debug build, not a Play Store release. The package name is a development identifier; the release identifier remains undecided.

Build investigation: Ninja exceeded Windows path limits. Limiting CMake object paths alone was insufficient, as were shorter intermediate directories inside the repo and user temp directory. The working command uses project-local Gradle initialization with a 250-character object-path limit and checkout-specific native intermediates under `C:/sl-cxx`. No dependency source or global settings were edited.

Verification on 2 December: APK built/installed, unconfigured login and cold callback passed; five native storage groups passed; partial purchase survived force-stop/reopen (2 requested, 0.5 bought, 1.5 remaining). Independent review found two guide issues (stale APK install after failed build; inconsistent device targeting), both corrected. Live provider checks remain blocked on intentionally absent provider setup.

Final automated verification on 7 December: all 76 tests and TypeScript checks passed. Metro was stopped after testing; the APK remains installed and needs Metro restarted for further testing.
