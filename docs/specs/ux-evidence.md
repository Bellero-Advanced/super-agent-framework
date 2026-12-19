# Spec — UX evidence must address UX

## 1. Purpose

Close B-249. A valid art review is evidence about art. The UX reviewer checks different criteria.

## 2. Rules

1. Extend [UX loop](ux-loop.md) rule 15. When a round has axis `ux` and supplies a page, require the parsed review kind to be `ux`, in addition to the existing file, card and computed verdict checks. Apply this to passes and failures. Name the mismatch and refuse before writing review, friction, state or verification evidence.
2. Preserve existing behavior when a page is omitted, on the spec axis and when rendering other page kinds. A valid UX failure still follows the [review round](review-rounds.md) and review stop rules. Name the actual axis in the framework friction summary (B-171).

## 3. Data

The page kind comes from the parsed page in `kit/tools-saf/lib/reviews.mjs`. The failed round's reasons are separate data.

## 4. Edge cases and errors

A filename, a matching subject, and a failure kind named UX cannot substitute for the page kind.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| UXEV-AC-01 | verified card and valid passing art page for it | record a UX pass with the page, then use a matching UX page | first refused with no writes, second stored with axis and page | integration |
| UXEV-AC-02 | verified card and valid failing art page for it | record UX failure with framework kind and area, then use a matching failing UX page | first refused with evidence and friction unchanged, second follows normal failure rules and names UX in friction | integration |

The current code checks card and verdict only, and the framework summary always names spec.

## 6. Out of scope

A new review axis, changing existing history or making every round require a page.
