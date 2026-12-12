# My Cashbook Pro V82
Existing login/signup layout retained. New registration requires 8 characters; existing login unchanged. Registration uses a script lock. Duplicate form submissions guarded. No server-side session authorization added.

Update Code.gs and deploy a new version of the existing Apps Script deployment; back up first. Upload source files with folder paths intact. GitHub Actions: Build signed release APK, using existing signing secrets. Download artifact and extract app-release.apk; share that APK, not the source ZIP. Same signing key required for updates. Test APK is debug-signed and not recommended for distribution. Native compilation and live backend testing not performed.
