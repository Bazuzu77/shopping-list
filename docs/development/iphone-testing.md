# Try the current app on an iPhone

This opens the development app inside Expo Go. It does not install a standalone Shopping app or enable household sharing.

1. Install [Expo Go from the App Store](https://apps.apple.com/us/app/expo-go/id982107779).
2. Connect the iPhone and Windows PC to the same Wi-Fi.
3. Open PowerShell and paste:

```powershell
cd 'C:\Users\SPG-NOTE\Documents\ChatGPT\Shopping list\.worktrees\offline-core'
$node = 'C:\Users\SPG-NOTE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
$pnpm = 'C:\Users\SPG-NOTE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\pnpm\bin\pnpm.cjs'
$env:Path = "$(Split-Path $node);$env:Path"
& $node $pnpm --dir apps/mobile exec expo login
& $node $pnpm --dir apps/mobile exec expo start --lan
```

4. Sign into Expo Go using the **same Expo account** as the PC. Scan the terminal QR code with the iPhone Camera, then open it in Expo Go. Allow local-network access if iOS asks. Keep PowerShell running.
5. Try adding a product, buying part of its amount, reopening the app and undoing a purchase. Use the storage-check link at the bottom and report any failure; iPhone verification is still pending.

Use `--lan`, not `--localhost`: localhost would point to the phone itself. If Wi-Fi routing blocks the connection, stop with Ctrl+C and replace `--lan` with `--tunnel`. [Expo connection instructions](https://docs.expo.dev/get-started/start-developing/)

**SDK compatibility:** this project uses SDK 58. If the installed Expo Go reports a mismatch, the App Store version is not sufficient. Expo documents building a compatible Expo Go version with `eas go` and distributing it through TestFlight; that route requires Apple Developer Program membership. We have not configured it. Do not change this project's SDK just to dismiss the error. [Version compatibility](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/)

A standalone iPhone beta will need signing and a development/TestFlight build setup. Windows can use Expo's cloud builds; macOS is needed for local Xcode builds. That release setup is a separate milestone. [iOS device build guide](https://docs.expo.dev/tutorial/eas/ios-development-build-for-devices/)
