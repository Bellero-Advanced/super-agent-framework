---
name: submodule-push-release
description: Review and authorize submodule pushes that deploy production.
---

# Submodule production deployments

Use this checklist when pushing a submodule ref triggers a production deployment.

1. Identify the submodule, deployment ref, reviewed commit, production target, parent repository's expected pointer, and recovery commit or release. Check these values in the project's non-deploying preview or staging procedure.
2. Set `live: true` on the deployment card and list the applicable active allow order in `orders`. Read the order with `task:order` and check that it covers the exact push and destination. If it does not cover them, stop for the owner.
3. Confirm the reviewed commit, deployment window, verification checks, and rollback procedure with the owner. Only the authorized operator proceeds under the recorded order.
4. Verify the deployed revision and service health. Record the release or rollback result and reconcile the parent repository's recorded submodule pointer with the reviewed deployment.
5. Record the order, dry-run evidence, result, and rollback details with `task:log live` in the main project folder.
