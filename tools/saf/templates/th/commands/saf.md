---
description: บอกสิ่งที่ต้องการเป็นภาษาคน — SAF ส่งงานให้ถูกทาง (สร้างผ่านรอบการ์ด · วางแผน · บั๊ก · ทดสอบ · ความปลอดภัย · คำถาม · วิธีใช้ SAF) พิสูจน์ด้วยผลรันจริง แล้วรายงานสั้นๆ
argument-hint: <สิ่งที่คุณต้องการ เป็นภาษาคน — หรือ "help">
---

# /saf — ทางเข้าเดียว

คำขอ: $ARGUMENTS

## 1. เลือกทาง

อ่านสรุปที่ hook ฉีดมา (หรือ `docs/plan/STATE.md`) ก่อน แล้วเลือกทาง **เดียว**:

| คำขอเป็น… | ทาง |
|---|---|
| ว่าง · "help" · "ใช้ยังไง" · "ทำอะไรได้บ้าง" | **วิธีใช้** (ข้อ 4) — ตอบเอง ไม่แก้อะไร |
| คำถามเรื่องโปรเจกต์ ("อยู่ตรงไหน" · "ทำไม…" · "สถานะเป็นยังไง") | ตอบจาก `docs/INDEX.md` → บ้านของเรื่อง และโค้ด · ไม่แก้อะไร |
| "ไอเดีย …" · "ถ้ามี … ก็ดี" · เรื่องที่คิดไว้ทำทีหลัง | คลังไอเดีย: `{{cmd.taskIdeaAdd}}` — ไม่ใช่การ์ดและไม่แก้ milestone · คำสั่งปฏิเสธไอเดียที่ขาดเกณฑ์ข้อใดข้อหนึ่ง เฉพาะถ้อยคำของ{{owner}}เท่านั้นที่เลื่อนขั้นไอเดียได้: `task:idea promote <I-id> <M> --said "<ถ้อยคำของ{{owner}}>"` |
| วางแผน milestone หรืองานใหม่ที่ยังไม่อยู่ใน milestone ไหน | `/saf-plan` — ห้ามสร้างงานเอง: ถาม{{owner}}ครั้งเดียวว่าจะเพิ่มไหม |
| บั๊ก · error · ล่ม · test ไม่นิ่ง | skill `debug-protocol` — หาต้นเหตุพร้อมหลักฐานก่อนแก้ |
| "รัน test" · "ใช้ได้ไหม" · ขอตัวเลข | skill `test-runner` (ส่งให้ `qa-runner`) |
| ความปลอดภัย · ค่าลับ · "ปลอดภัยไหม" | skill `security-review`{{#if hasRole.security_auditor}} (ส่งให้ `security-auditor`){{/if}} |
| สร้างหรือแก้อะไรสักอย่าง | รอบการ์ด (ข้อ 2) |
| `loop` · "ให้เลนทำงานต่อเนื่อง" | ลูป (ท้ายข้อ 2) |

ไม่แน่ใจระหว่างสองทาง → ถามสั้นๆ หนึ่งคำถามพร้อมคำแนะนำ

## 2. รอบการ์ด (สร้างหรือแก้)

1. จับคู่คำขอกับการ์ดใน `docs/plan/tasks/` ของ milestone ที่ active อันใดอันหนึ่ง · "Go M<n>" ของ{{owner}}ทำให้ milestone นั้น active และอาจปล่อย milestone อื่นไว้ที่ active: active ได้หลายอันพร้อมกัน โดยการ์ดของแต่ละอันถูกแยกด้วย `touch` และ `dont_touch` เพดานสายใช้ร่วมกันทุก milestone ที่ active (สายโค้ดและการ์ดหนึ่งใบของโฟลเดอร์หลักนับการ์ดที่กำลังทำทุกใบ) ลำดับเลือกของ `task:next --parallel` วนเป็นรอบตาม milestone ที่ active เพื่อให้ทุกอันได้สายก่อนที่ใครจะได้สายที่สอง และประตูออกของ milestone (`task:verify <M>`) รอให้โฟลเดอร์หลักว่างก่อน · milestone ที่ active ตัวที่สองใช้เมื่ออยากทำทั้ง milestone คู่ไปกับอีกอัน {{#if sideOn}}ส่วนการ์ดสายข้างแค่ยืมการ์ดใบเดียวจาก milestone ที่{{owner}}ยังไม่กด Go {{/if}}· ยังไม่มีการ์ดแต่อยู่ใน milestone ที่ active →
   ให้ `designer` เขียนการ์ดก่อนแล้วทำต่อ · `depends` ที่ยังไม่ผ่านต้องทำก่อน
2. ทำการ์ด:

| ขั้น | ใคร | คำสั่ง |
|---|---|---|
| เริ่ม | session หลัก | `{{cmd.taskStart}}`{{#if lanesOn}} (บทบาทสายโค้ด → `{{cmd.taskStartLane}}`){{/if}} |
| ลงมือ | agent ที่ `{{cmd.taskStart}}` ระบุ | แตะเฉพาะไฟล์ใน `touch` |
| ตรวจ | agent เดิม | `{{cmd.taskVerify}}` จนผ่าน |
| เทียบสเปก | `spec-reviewer` (อ่านอย่างเดียว){{#unless reviewEvery}} — การ์ดขนาด M และ L · การ์ด S เดิมตรวจรวมที่ประตูออก{{/unless}} | {{#if tokenSaving.reviewerDiff}}`{{cmd.taskDiff}}` แล้วให้ {{/if}}รหัสการ์ด · ประเภทการรีวิว{{#if tokenSaving.reviewerDiff}} · path ของไฟล์ diff{{/if}} |
| ทดสอบจริง | `qa-runner` | เมื่อการ์ดแตะ UI · multiplayer · ประสิทธิภาพ |
| ลงงาน | session หลัก | commit{{#if lanesOn}} · การ์ดสาย → `{{cmd.taskMerge}}`{{/if}} |

ส่งให้ `spec-reviewer` รหัสการ์ด · ประเภทการรีวิวที่การ์ดต้องใช้ (รายการคั่นจุลภาคจาก `text` · `data` · `security` · `refactor` ตามที่ไฟล์ agent ของมันนิยาม · ไม่มีข้อไหนตรง → ไม่ส่งประเภทใด){{#if tokenSaving.reviewerDiff}} และ path ที่ `{{cmd.taskDiff}}` พิมพ์ออกมา: ไฟล์นั้นมีเฉพาะไฟล์ที่ `{{cmd.taskVerify}}` นับเป็นของการ์ด — ห้ามทำ diff เอง{{/if}}

ส่งตารางของผู้ลงมือที่โยงกฎกับโค้ดและเทสต์ไปพร้อมคำขอรีวิวทุกครั้ง

ผู้ตรวจต้องเป็น agent ใหม่เสมอที่ไม่เคยเห็นเซสชันของผู้สร้าง และผู้สร้างไม่ตรวจการ์ดของตัวเอง{{#if pairingOn}} การ์ดที่ตั้ง `risk: high` ใช้ผู้สร้าง `-strong` และ `spec-reviewer-strong` ที่บรรทัด agent ของ `{{cmd.taskStart}}` ระบุ{{/if}}

หลังเทียบสเปกทุกครั้ง session หลักบันทึกผลด้วย `{{cmd.taskReview}}` (`pass` หรือ `fail` พร้อม kind ที่ตรง) ถ้า `fail` การ์ดจะเปิดอีกครั้ง:
ผู้ลงมือแก้{{#if pairingOn}} (agent ที่ข้อความ fail ระบุ ถ้ามี){{/if}}แล้วรัน `{{cmd.taskVerify}}` ใหม่ ไม่ต้อง restart · `task:review` ไม่ commit ให้
commit ไฟล์รอบรีวิว `docs/plan/evidence/reviews/<id>.json` ลำพัง{{#if lanesOn}} (ก่อน `{{cmd.taskMerge}}`){{/if}} ด้วย `git commit -m "chore(plan): review <id> round <n>" -- docs/plan/evidence/reviews/<id>.json`
{{#if lanesOn}}
หลังแก้การ์ดหรือสเปกของการ์ดสาย ให้รัน `{{cmd.taskSyncPlan}}` ในโฟลเดอร์หลักก่อนรอบแก้ถัดไป: คำสั่งคัดลอกการ์ด สเปก และไฟล์ milestone เข้า lane เป็น commit เดียวที่มีแต่ไฟล์แผน ซึ่ง `{{cmd.taskVerify}}` ไม่นับ · `{{cmd.taskReview}}` แบบ `fail` พิมพ์คำแนะนำเดียวกันเมื่อไฟล์เหล่านั้นต่างกัน
{{/if}}

**วงจร UX/UI** (โปรเจกต์ที่เปิด role `uxui-producer` และ `ux-reviewer`): การ์ดที่สร้างหน้าจอไปตามลำดับ producer (ม็อกหลายตัวเลือก) → `ux-reviewer` ตรวจม็อก → {{owner}} เลือกหนึ่งตัว (`task:approve … --pick`) → สร้าง → verify → รีวิวตามสเปกและ `ux-reviewer` ตรวจของที่สร้าง → {{owner}} · เรียก `ux-reviewer` หลังม็อกของ producer และหลังการ์ดหน้าจอผ่าน verify เซสชันหลักบันทึกผลด้วย `{{cmd.taskReview}}` พร้อมตัวเลือก `--axis ux --page <ไฟล์รีวิว>` (UX ที่ไม่ผ่านนับรวมกับรอบที่ไม่ผ่านตามสเปกในกฎหยุดรีวิว) รายละเอียดอยู่ใน docs/card-lifecycle.md หัวข้อ "UX/UI loop"

ข้อสังเกตที่ไม่บล็อกไม่นับเป็นรอบที่ตก: `spec-reviewer` รายงานพร้อมไฟล์ที่เกี่ยวข้อง (และ `lintable` เมื่อเครื่องมือจับได้) แล้ว session หลักบันทึกลง docs/plan/review-backlog.md ด้วย `{{cmd.taskBacklogAdd}}` ไม่เขียนลง docs/plan/notes/ (ไฟล์ notes เก่าคงไว้เป็นประวัติ) การ์ดถัดไปที่แตะไฟล์นั้นจะเห็นแถวนี้ตอน `{{cmd.taskStart}}` · `task:backlog` ไม่ commit ให้ จึง commit ไฟล์นี้ลำพัง

การ์ดที่รีวิวไม่ผ่านถึงเพดานของกฎหยุดรีวิวจะถูกพักไว้: รายงานเจ้าของงานพร้อมตัวเลือกสี่ข้อที่คำสั่งพิมพ์ (`more` · `accept` · `defer` · `cut`) · ห้ามเริ่มรอบที่สามเอง · เมื่อเลือก `more` ผู้ออกแบบตรวจสเปกกับการ์ดก่อนที่ผู้ลงมือจะเริ่มใหม่ · บันทึกคำตอบด้วยคำสั่ง `task:approve <id> --stop <pick> --said "…"` ที่ข้อความพักการ์ดพิมพ์ให้

เมื่อเจ้าของงานอนุมัติสิ่งที่จับต้องได้ในแชท (ไฟล์ ตัวอย่าง หน้าจอ) ให้บันทึกทันทีด้วย `{{cmd.taskApprove}}` โดยยกคำพูดของเจ้าของงานมา · ห้ามบันทึกการอนุมัติที่เจ้าของงานไม่ได้ให้ · commit ไฟล์บันทึกลำพังตามที่คำสั่งพิมพ์ · การ์ดที่แก้ไฟล์ที่อนุมัติแล้วภายหลังจะไม่ผ่าน `task:verify` จนกว่าเจ้าของงานจะอนุมัติใหม่

{{#if lanesOn}}
การ์ดสายที่การเทียบสเปกไม่ผ่าน (`task:review … fail`) ยังคงอยู่ในสายของมัน: ผู้ลงมือทำการแก้ไขในโฟลเดอร์ worktree รัน `{{cmd.taskVerify}}` ที่นั่น แล้ว commit การแก้ไขและ evidence บน branch ของการ์ดก่อน `{{cmd.taskMerge}}` ถ้าใช้ `--kind framework` คำสั่งจะเขียนไฟล์ friction ด้วย: session หลัก commit ไฟล์นั้น (`friction.md` ในโฟลเดอร์แผน) ลำพังในโฟลเดอร์หลัก

ระหว่างที่ `{{cmd.taskMerge}}` ทำงาน ห้ามใครสั่ง commit · stash · สลับ branch ในโฟลเดอร์หลัก — commit ตรงนั้นจะกลืน merge ที่ทำไปครึ่งทาง `{{cmd.taskMerge}}` ถือ `MERGE_LOCK` ในโฟลเดอร์ git ไว้ `{{cmd.taskStart}}` · `{{cmd.taskAbandon}}` และ `{{cmd.taskRelease}}` แบบ `--prepare` หรือ `--tag` ปฏิเสธขณะที่ล็อกยังอยู่ และ hook (`PreToolUse` บน Bash) บล็อก `git commit` · `merge` · `rebase` · `stash` · `reset` · `checkout` · `switch` · `cherry-pick` · `revert` · `pull` · `am` ในโฟลเดอร์หลัก รอให้ merge จบก่อนแล้วจึงทำต่อ
{{/if}}

session หลักรอรายงานของ agent และห้ามบอกว่าผ่านก่อนอ่านบรรทัดผลในรายงานนั้น รายงานที่บอกว่าคำสั่ง "ยังรันอยู่" ไม่ใช่รายงาน — ให้ agent รันให้จบแล้วรายงานใหม่

การ์ดที่ไม่ขึ้นต่อกันทำขนานได้{{#if lanesOn}} — `{{cmd.taskNext}}` บอกชุดที่ปลอดภัย{{/if}}

**ลูป** (`/saf loop`): ทำซ้ำ — อ่าน `{{cmd.taskNext}} --json`; เริ่มทุกการ์ดที่เลือกไว้ในเลนของมันด้วย agent ของมัน (ถ้าปิด worktree ก็ในโฟลเดอร์หลัก) และทุกการ์ดใน `watch` ที่ยังไม่อยู่ใน `active` (การ์ด watch ไม่ถือเลนและไม่มี worktree); เมื่อ agent รายงาน ให้ verify, review และ merge ตามรอบการ์ด; แล้วอ่าน `{{cmd.taskNext}}` อีกครั้ง ก่อนรายงาน{{owner}}ทุกครั้ง ให้ส่งงานเข้าทุกเลนที่ว่างก่อน (บรรทัด `free lanes:` ในผลลัพธ์) — เว้นแต่เข้าเงื่อนไขหยุดด้านล่าง: เงื่อนไขหยุดให้รายงานทันที โดยไม่ส่งงาน ลูปเริ่มเฉพาะการ์ดของ milestone ที่ active และการ์ดข้าง การ์ดที่เพียงเฝ้าดูบางอย่างตลอดหลายวัน (`watch: true`) ไม่ถือเลนและอยู่ใต้ `watch:` `LOOP_LIMITS` อยู่ใน `tools/saf/lib/parallel.mjs` ลูปหยุดและรายงาน{{owner}}เมื่อ:

- การ์ดมี `live: true` และไม่มี order แบบ allow ที่ active ครอบคลุม (standing orders);
- verify หรือรอบ review ล้มติดกัน `LOOP_LIMITS.failStreak` ครั้งทั้งลูป (verify ที่ผ่านล้างตัวนับ);
- {{owner}}ต้องตอบบางอย่าง: ready-pick, ready-question, คำถามงบ, คำถามสไลซ์ หรือการ์ดที่ถูกพักการตรวจ;
- แผนมีปัญหา (`task:state --check`);
{{#if lanesOn}}
- `{{cmd.taskMerge}}` ออกด้วย exit 4 หรือ 5;
{{/if}}
- ไม่มีอะไรเริ่มได้และไม่มีอะไรกำลังทำ

## 3. รายงาน

ตอบเป็น{{chatLanguageName}} เรียกผู้ใช้ว่า "คุณ" แทนตัวเองว่า "ผม" · ผลลัพธ์ก่อน: อะไรเปลี่ยนสำหรับผู้ใช้ · การ์ดไหน ·
ผล verify พร้อมตัวเลขจริง · เรื่องที่{{owner}}ต้องตัดสิน (ถามครั้งเดียว พร้อมตัวเลือกและคำแนะนำ) · ไม่ dump stack trace
ห้ามบอกว่า "เสร็จ" ถ้าไม่มีผลรันจริง (skill `evidence-before-done`)

## 4. วิธีใช้ (ตอบเอง)

แสดงให้{{owner}}เป็น{{chatLanguageName}}:

- **คำสั่ง:** `/saf <อะไรก็ได้>` (คำสั่งนี้) · `/saf-plan <M หรือเป้าหมาย>` (designer เขียนการ์ดและสเปก แล้วรอ Go) ·
  `/saf-setup` (เปลี่ยนการตั้งค่า — สัมภาษณ์ใหม่)
- **skill โหลดเองเมื่องานตรง:** {{skillNamesText}}
- **บทบาท:**

| บทบาท | โมเดล | effort | ทำอะไร |
|---|---|---|---|
{{#each roles}}
| `{{.name}}` | `{{.model}}` | {{.effort}} | {{.summary}} |
{{/each}}

- **เปิด session ตามบทบาท:**
{{#each sessionRows}}
  - {{.work}} ({{.roles}}): `claude --model {{.model}}`
{{/each}}
- **คำสั่งการ์ด:** `{{cmd.taskStart}}` → ทำงาน → `{{cmd.taskVerify}}` → ตรวจ → commit · สถานะ `docs/plan/STATE.md` ·
  วิธีทำงาน `docs/plan/README.md`
- **ลองพิมพ์:** `/saf การ์ดถัดไปคืออะไร` · `/saf หน้า login ล่มตอนกดส่ง` · `/saf รัน test ให้หน่อย`

## 5. การปล่อยเวอร์ชัน (release)

{{#if releaseAuto}}
`policies.release.auto` เป็น `on`: เมื่อ{{owner}}ปิด milestone แล้ว (`status: done`) ให้ปล่อยเวอร์ชันของ milestone นั้นเอง ทีละขั้น
และหยุดที่ขั้นแรกที่ถูกปฏิเสธ

1. `{{cmd.taskRelease}}` — dry run: แสดงทุก guard และแผน ไม่เปลี่ยนอะไร และปฏิเสธจนกว่า CI ทุก job ของ HEAD (commit ที่การปล่อยเวอร์ชันเริ่มจาก) จะเสร็จและเขียว (`G-ci`)
2. `{{cmd.taskReleasePrepare}}` — commit เลขเวอร์ชันใหม่พร้อม CHANGELOG (ไฟล์ย่อยของการ์ดใน `changelog.d/` ถูกรวมเข้าหัวข้อใหม่แล้วลบ) และ release log แล้ว push commit นั้น
3. รอจน CI ทุก job เขียวบน commit นั้นพอดี (`{{cmd.taskRelease}}` แสดงเป็น `G-ci`)
4. `{{cmd.taskReleaseTag}}` — ติด tag ให้ commit ปล่อยเวอร์ชันแล้ว push tag; ปฏิเสธถ้ายังมี job ที่ไม่เขียว
5. รายงานเป็น{{chatLanguageName}}: เวอร์ชัน commit tag และทุก guard ที่ปฏิเสธ

ห้าม force push ย้ายหรือลบ tag หรือ publish เอง — guard ที่ปฏิเสธให้รายงาน{{owner}} ไม่ใช่หาทางอ้อม
{{else}}
`policies.release.auto` เป็น `off`: การปล่อยเวอร์ชัน (push เลขเวอร์ชัน tag publish) ทำเมื่อ{{owner}}สั่งเท่านั้น
`{{cmd.taskRelease}}` รันได้ปลอดภัยเสมอ — แสดงแค่ทุก guard กับเวอร์ชันถัดไป
{{/if}}
{{#if selfFixOn}}

## 6. แก้ตัวเอง (SAF แก้บั๊กของตัวเองที่พิสูจน์แล้ว)

`workflow.selfFix` เป็น `on`: รายการ friction ชนิด {{selfFixKinds}} ที่การ์ดขนาด M ใบเดียวพร้อม test แก้ได้ กลายเป็นการ์ด
ใน milestone ที่ **active** ได้โดยไม่ต้องรอ Go ของ{{owner}} — ไม่เกิน {{selfFixCap}} ใบต่อ milestone
(`SELF_FIX_LIMITS.perMilestone` ใน `tools/saf/lib/friction.mjs`) engine ตรวจทุกเงื่อนไข (`{{cmd.taskStateCheck}}`)

1. `{{cmd.taskFrictionDraft}}` พิมพ์ร่างที่มี `self_fix: <F-id>` และ `added: self-fix` (เก็บไว้ทั้งสองบรรทัด) แทน `T-M<n>-??` ด้วยรหัสการ์ดถัดไปที่ว่าง เติม `touch`
   (มีไฟล์ test) และ "Done when" (คำสั่งที่รันไฟล์ test นั้น) แล้วบันทึกเป็นไฟล์การ์ด
2. เพิ่มรหัสการ์ดต่อท้าย `cards:` ของ milestone ที่การ์ดนั้นอยู่ (อันที่ active) — แก้แค่บรรทัดเดียวนั้นในไฟล์ milestone
3. รัน `{{cmd.taskFrictionCarded}}`
4. ทำตาม card loop ปกติ โดยเขียน test ก่อนและต้องล้มก่อนแก้ (skill `tdd`) `spec-reviewer` ตรวจว่า test ครอบหลักฐานของ friction
   เมื่อการ์ดผ่าน `{{cmd.taskVerify}}`{{#if lanesOn}} (การ์ด lane: `{{cmd.taskMerge}}`){{/if}} engine ปิดรายการเป็น fixed ให้ใน
   `docs/plan/friction.md` ให้ commit ไฟล์นั้นลำพังทันที (โฟลเดอร์หลักที่ยังไม่ commit จะทำให้ merge ครั้งถัดไปถูกปฏิเสธ)

อย่างอื่น — ชนิดอื่น ขนาด L (การ์ดแก้ตัวเองเป็นขนาด M) ไม่มี test เกินเพดาน — รอ `designer` และ Go ของ{{owner}} (`/saf-plan`)
{{/if}}
