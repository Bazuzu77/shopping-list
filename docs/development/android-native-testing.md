# Run the Android debug app on this PC

This installs **Household Shopping (development)** as its own app, with package `com.bazuzu77.shoppinglist.dev`. It uses separate app storage from Expo Go, so the existing Expo Go test lists are preserved. No Supabase project is needed to check the unconfigured sign-in screen.

## Prepare PowerShell

```powershell
cd 'C:\Users\SPG-NOTE\Documents\ChatGPT\Shopping list\.worktrees\offline-core'
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
$env:ANDROID_HOME = 'C:\Users\SPG-NOTE\AppData\Local\Android\Sdk'
$env:ANDROID_AVD_HOME = "$PWD\.superpowers\android"
$node = 'C:\Users\SPG-NOTE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
$pnpm = 'C:\Users\SPG-NOTE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\pnpm\bin\pnpm.cjs'
$env:Path = "$(Split-Path $node);$env:JAVA_HOME\bin;$env:Path"
```

Reuse the running `shopping` emulator. If it is stopped, open it with:

```powershell
Start-Process -FilePath "$env:ANDROID_HOME\emulator\emulator.exe" -ArgumentList '-avd shopping -no-snapshot -gpu swiftshader_indirect'
```

## Build and run

```powershell
& $node $pnpm --dir apps/mobile exec expo prebuild --platform android --no-install
if ($LASTEXITCODE -ne 0) { throw 'Android project generation failed' }
Push-Location apps/mobile/android
$env:NODE_ENV = 'development'
try {
    ./gradlew.bat app:assembleDebug -x lint -x test --build-cache -PreactNativeArchitectures=x86_64 -PshoppingNativeBuildRoot=C:/sl-cxx -I ../../../scripts/android-windows.gradle
    if ($LASTEXITCODE -ne 0) { throw 'Android build failed; APK was not installed' }
} finally { Pop-Location }
& "$env:ANDROID_HOME\platform-tools\adb.exe" -s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
if ($LASTEXITCODE -ne 0) { throw 'APK installation failed' }
```

Stop if the build reports a failure; install only after `BUILD SUCCESSFUL`. The first build downloads Gradle and required Android build dependencies. Later builds reuse them. The generated `apps/mobile/android` directory is ignored by Git. This command builds for the x86_64 emulator; physical Android devices may require arm64-v8a instead.

This checkout has a long Windows path. The local Gradle script sets CMake's object-path limit to 250. The command above places native intermediates under short, checkout-specific folders in `C:\sl-cxx`. Both are needed to leave enough room for generated code filenames; even this machine's user temporary directory was too long. Source and APK output remain in the repository; the script changes no global Gradle settings or library source. If that drive location is unavailable, choose another equally short writable directory through `shoppingNativeBuildRoot`. See [CMake's path-limit documentation](https://cmake.org/cmake/help/latest/variable/CMAKE_OBJECT_PATH_MAX.html).

After installing, start Metro. For later JavaScript-only changes, skip rebuilding and start here:

```powershell
& $node $pnpm --dir apps/mobile exec expo start --localhost
```

In another terminal, route the emulator to Metro and open the installed app:

```powershell
& 'C:\Users\SPG-NOTE\AppData\Local\Android\Sdk\platform-tools\adb.exe' -s emulator-5554 reverse tcp:8081 tcp:8081
& 'C:\Users\SPG-NOTE\AppData\Local\Android\Sdk\platform-tools\adb.exe' -s emulator-5554 shell am start -n com.bazuzu77.shoppinglist.dev/.MainActivity
```

## Local checks

1. Add an item and make a partial purchase. Force-stop and reopen this app; the saved list should return.
2. Open **Test Google / GitHub sign-in**. Without configuration, it should explain that a test service must be configured and disable both provider buttons.
3. Open `household-shopping-dev://dev/sign-in?code=local-test` through Android. A callback without an active login must not sign anyone in.
4. Run the phone storage checks from the shopping screen and expect five PASS groups.

Real Google/GitHub login still requires the [provider setup](social-sign-in.md). Do not put secrets in chat or the app configuration. A local callback check does not prove that the providers work.

Build output, when successful: `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`. This is a debug APK requiring Metro, not a standalone release for distribution.

Reference: [Expo local debug builds](https://docs.expo.dev/guides/local-app-development/).

## Verified on this machine — 2 December 2026

- Native x86_64 debug APK built successfully and installed on `emulator-5554` (Android 14 / API 34).
- The shopping screen loaded through Metro. A request for 2 litres with a 0.5-litre purchase still showed **1.5 remaining** after force-stop and cold reopen.
- The unconfigured sign-in screen showed its setup message and disabled both provider buttons.
- A cold launch with `household-shopping-dev://dev/sign-in?code=local-test` opened that screen without signing in or displaying the dummy code.
- All five native SQLite groups passed: restart/order/serialization/idempotency; rollback after outbox; rollback after projection; account isolation/sign-out/preferences; account binding.

Build prerequisites installed during preparation: Gradle 9.4.1, SDK platform 37, build tools 36 and 37, NDK 27.1.12297006 and CMake 3.22.1. Java 17 was already installed. No hosted service or provider account was created. Live provider/browser-return testing with configured accounts and iPhone testing remain outstanding.

Local evidence is kept in the ignored `.superpowers` folder: `android-native-build.log`, `native-sign-in.xml`, `native-cold-callback.xml`, `native-storage-checks.xml`, and `native-reopen.xml`.
