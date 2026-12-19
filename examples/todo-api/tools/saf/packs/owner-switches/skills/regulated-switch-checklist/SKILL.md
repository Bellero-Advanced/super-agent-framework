---
name: regulated-switch-checklist
description: Document owner-only switches for regulated integrations.
---

# Owner-only switches

Use this checklist for teams that gate access to regulated integrations with a switch only the owner can change.

1. Record the integration, switch, current state, intended state, environment, prerequisites, expected effect, and recovery procedure. Identify the evidence the owner needs before deciding.
2. Check the active standing orders with `task:order`. The card's `orders` must cite the relevant active allow order for a live action. Record any exceptions or prohibitions and stop if the order does not cover the planned work.
3. Prepare tests and evidence in a non-live environment. Keep the live switch under the owner's control. Ask the owner to make the change in the agreed window and record their confirmation.
4. Check the resulting state against the agreed success criteria. If the criteria fail, inform the owner and give them the prepared recovery procedure. Record the result and any recovery in the card evidence.
