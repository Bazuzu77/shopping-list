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

## Build only when needed

If the APK already built successfully, skip this section. Build before starting the emulator to reduce competing memory and CPU use.

```powershell
& $node $pnpm --dir apps/mobile exec expo prebuild --platform android --no-install
if ($LASTEXITCODE -ne 0) { throw 'Android project generation failed' }
Push-Location apps/mobile/android
$env:NODE_ENV = 'development'
try {
    ./gradlew.bat app:assembleDebug -x lint -x test --build-cache -PreactNativeArchitectures=x86_64 -PshoppingNativeBuildRoot=C:/sl-cxx -I ../../../scripts/android-windows.gradle
    if ($LASTEXITCODE -ne 0) { throw 'Android build failed; APK was not installed' }
} finally { Pop-Location }
```

Stop if the build reports a failure; install only after `BUILD SUCCESSFUL`. The first build downloads Gradle and required Android build dependencies. Later builds reuse them. The generated `apps/mobile/android` directory is ignored by Git. This command builds for the x86_64 emulator; physical Android devices may require arm64-v8a instead.

This checkout has a long Windows path. The local Gradle script sets CMake's object-path limit to 250. The command above places native intermediates under short, checkout-specific folders in `C:\sl-cxx`. Both are needed to leave enough room for generated code filenames; even this machine's user temporary directory was too long. Source and APK output remain in the repository; the script changes no global Gradle settings or library source. If that drive location is unavailable, choose another equally short writable directory through `shoppingNativeBuildRoot`. See [CMake's path-limit documentation](https://cmake.org/cmake/help/latest/variable/CMAKE_OBJECT_PATH_MAX.html).

## Start the emulator, then install

On this machine, the older SDK emulator (32.1.11) showed graphics errors and Android System UI hangs. A separate verified Google stable runtime (37.3.10) is available in the checkout. The SDK copy and virtual-phone data were preserved.

Reuse the running `shopping` emulator. Otherwise:

```powershell
$emulator = "$PWD\.superpowers\emulator-current\emulator\emulator.exe"
Start-Process -FilePath $emulator -ArgumentList '-avd shopping -port 5554 -no-snapshot -gpu swiftshader -memory 3072 -feature -Vulkan'
```

The runtime folder is local and ignored by Git. On a new machine, install a current stable Android Emulator through Android Studio's SDK Manager and use its executable path instead.

Wait for Android to finish booting before installing. This check is bounded, so an exited emulator cannot leave the terminal waiting forever:

```powershell
$adb = "$env:ANDROID_HOME\platform-tools\adb.exe"
$bootDeadline = (Get-Date).AddMinutes(5)
do {
    $boot = & $adb -s emulator-5554 shell getprop sys.boot_completed 2>$null
    if ($LASTEXITCODE -eq 0 -and "$boot".Trim() -eq '1') { break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $bootDeadline)
if ("$boot".Trim() -ne '1') { throw 'Emulator did not finish booting. Run adb devices -l and check the emulator window.' }
& $adb -s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
if ($LASTEXITCODE -ne 0) { throw 'APK installation failed' }
```

`device 'emulator-5554' not found` means no emulator with that serial is connected. It is not a Gradle compilation error. Check `& $adb devices -l`; if the intended phone has a different serial, use that serial consistently.

## Open the app

Start Metro. For later JavaScript-only changes, skip rebuilding and reinstalling:

```powershell
& $node $pnpm --dir apps/mobile exec expo start --localhost
```

In another terminal, route the emulator to Metro and open the installed app:

```powershell
& 'C:\Users\SPG-NOTE\AppData\Local\Android\Sdk\platform-tools\adb.exe' -s emulator-5554 reverse tcp:8081 tcp:8081
& 'C:\Users\SPG-NOTE\AppData\Local\Android\Sdk\platform-tools\adb.exe' -s emulator-5554 shell am start -n com.bazuzu77.shoppinglist.dev/.MainActivity
```

Use the app's **React Native Dev Menu → Change Bundle Location → `localhost:8081` → Apply Changes**. Open the menu with `adb -s emulator-5554 shell input keyevent 82`. This saved setting uses the ADB reverse connection above. During troubleshooting, the default `10.0.2.2` route delivered a bundle with missing bytes and caused JavaScript syntax errors; the localhost route delivered the complete bundle. Reapply `adb reverse` after restarting the emulator.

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

## Startup recovery — 9 December 2026

The APK build succeeded, but installation reported a missing emulator. Windows had recorded a QEMU memory-leak warning. Reproduction showed guest memory/swap pressure during Google app updates, graphics errors, and repeated Android System UI hangs on emulator 32.1.11. The precise cause of the original process exit was not established.

Recovery used the already-built APK, emulator 37.3.10 in the separate local folder above, 3072 MB guest RAM, software graphics and Vulkan disabled. A remaining Android System UI hang was cleared using its **Close app** option (this restarts Android's System UI, not the shopping app). The shopping screen then loaded and responded to account switching, with the saved list intact. Metro and the emulator were left running for testing.

A separate bundle-transfer problem was reproduced: the file downloaded through `10.0.2.2` lacked bytes and failed Hermes parsing. The file received through `localhost:8081` with ADB reverse was complete and passed parsing. The app's saved bundle-location setting now uses localhost. If System UI hangs recur, do not treat this one successful recovery as proof of long-term emulator stability; capture the startup logs and guest workload again.
