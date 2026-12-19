---
name: store-release-checklist
description: Stage iOS and Android store releases with owner sign-off.
---

# Mobile store releases

Use this checklist for teams that distribute a mobile app through the App Store or Google Play.

1. Record the app identifiers, release version, build number, platform targets, and release owner. Prepare the store listings, release notes, screenshots, privacy disclosures, and review details. Check that the listings and the release candidate describe the same version.
2. Use the project's pinned build procedure for EAS or the platform build. Record the build identifier and test results. For iOS, validate the candidate in TestFlight before submitting it for App Store review. For Android, validate the candidate on a Play test track before production.
3. Plan each Play staged rollout percentage in the release card. Record the promotion criteria, monitoring interval, and criteria for halting at each stage. Record how to pause distribution or ship a corrected build.
4. Obtain and record the owner's explicit sign-off before each release step, including building, uploading to a test track, submitting store listings, releasing, and increasing the rollout percentage. Use `task:approve … --files` to pin approved release files. For live actions, use a `live: true` card and check its `orders` before acting.
5. Record the final distribution status and any issues or rollback actions in the release evidence.
