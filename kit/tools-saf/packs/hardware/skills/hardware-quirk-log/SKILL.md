---
name: hardware-quirk-log
description: Record hardware and protocol quirks and protect vendor binaries.
---

# Hardware and protocol quirks

Use this checklist for teams that integrate external devices, firmware, drivers, or proprietary protocols.

1. Record the device model, hardware revision, firmware version, connection type, and documented protocol version. Identify the binaries that came from the vendor and list their paths in the card's `dont_touch`.
2. Keep a quirk log in the project. For each quirk, record the affected versions and conditions, expected and observed behavior, a reproduction case, any workaround, and a reference to the vendor documentation or issue.
3. Test the workaround against the affected hardware and an unaffected configuration. Record which checks came from real hardware and which came from a simulator. Save sanitized traces or measurements in paths covered by the card's `touch`.
4. Recheck the quirk when the hardware or firmware changes. Record the evidence before narrowing the affected versions or removing the workaround.
