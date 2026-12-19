# Product evidence after release

Write the outcome signal in the milestone's [problem brief](plan/briefs/_template.md) as a single paragraph. SAF uses the first non-empty paragraph outside code fences. You can wrap it across lines. A blank line, a heading or a new list item ends the paragraph.

Add the optional Measurement section to record the baseline, target, source of evidence and decision rule. Reports show any omitted fields as unknown when the section is present. Older briefs work as written.

Run `npm run task:report -- M1 --html` with your milestone ID to write both the Markdown report and an offline HTML page. The product summary shows the signal, any measurements, promoted ideas, discovery outcomes and the owner's outcome decision. It identifies an absent brief, a missing or unreadable file, and a brief without a signal.

Delivery evidence and outcome evidence answer different questions. The product summary suggests planning an outcome check when the milestone has no outcome gate and collecting a baseline while the milestone awaits release.

Once the release tag exists, run `npm run task:watch -- M1` to see the complete signal. Watch displays the existing outcome answer when one has been recorded. If the outcome gate is awaiting an answer, watch shows the approval command. Ask the owner what changed, then use the command to record their answer.

```sh
npm run task:approve -- M1 --outcome unclear --said "Two sessions finished. I still need to see a handoff."
```

The summary shows the latest recorded answer and the owner's words. A `moved` answer suggests checking what to retain, `not-moved` suggests revisiting the hypothesis, and `unclear` suggests seeking more evidence.

See [time-based gates](specs/time-gates.md) for how the release and watch workflow works.
