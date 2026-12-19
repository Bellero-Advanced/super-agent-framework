# Recurring review findings · ข้อทักท้วงซ้ำจากการรีวิว

## English

From the project root, replace `M7` with the milestone you want to inspect. Text follows the configured document language. The JSON form provides the same counts, round numbers and action IDs for scripts. Both forms read the local plan without changing files or displaying reviewer notes or owner words.

```sh
node tools/saf/bin/factory.mjs M7
node tools/saf/bin/factory.mjs M7 --json
```

A finding kind recurs when it appears in at least two distinct failed rounds of the same listed card. The report shows those round numbers and a check to repeat before the next independent review. A later pass preserves earlier failures. Cards without reviews and cards with unreadable histories appear separately. Unreadable histories make the review counts incomplete.

In this repository, the M7 commands show 42 failed rounds, five cards with recurring findings, and zero added rework cards. For example, `T-M7-08` repeats `missing-test` and `docs` in rounds 1 and 2. Added rework counts extra cards marked `review-bounce` or `fix`. Failed rounds count review attempts within a card.

## ภาษาไทย

รันคำสั่งจากโฟลเดอร์หลักของโปรเจกต์ โดยเปลี่ยน `M7` เป็นไมล์สโตนที่ต้องการดู รายงานแบบข้อความใช้ภาษาเอกสารที่ตั้งไว้ ส่วน JSON มีตัวเลข หมายเลขรอบ และรหัสขั้นตอนตรวจซ้ำชุดเดียวกันสำหรับใช้ในสคริปต์ ทั้งสองแบบอ่านแผนในเครื่องโดยไม่แก้ไฟล์ ไม่แสดงบันทึกของผู้รีวิวหรือถ้อยคำของเจ้าของ

```sh
node tools/saf/bin/factory.mjs M7
node tools/saf/bin/factory.mjs M7 --json
```

ข้อทักท้วงถือว่าซ้ำเมื่อพบประเภทเดียวกันในรอบรีวิวที่ไม่ผ่านอย่างน้อยสองรอบของการ์ดเดียวกันที่อยู่ในไมล์สโตน รายงานแสดงหมายเลขรอบและขั้นตอนที่ควรตรวจซ้ำก่อนส่งให้ผู้รีวิวอิสระอีกครั้ง รอบที่ผ่านภายหลังยังเก็บประวัติรอบที่ไม่ผ่านไว้ รายงานแสดงการ์ดที่ไม่มีประวัติรีวิวแยกจากการ์ดที่อ่านประวัติไม่ได้ หากมีประวัติที่อ่านไม่ได้ ยอดรีวิวจะยังไม่ครบ

เมื่อรันคำสั่งสำหรับ M7 ใน repo นี้ จะเห็นรอบรีวิวที่ไม่ผ่าน 42 รอบ การ์ดที่มีข้อทักท้วงซ้ำ 5 ใบ และการ์ดแก้งานที่เพิ่ม 0 ใบ เช่น `T-M7-08` พบ `missing-test` และ `docs` ซ้ำในรอบ 1 และ 2 ยอดการ์ดแก้งานที่เพิ่มนับการ์ดใหม่ที่ระบุ `review-bounce` หรือ `fix` ส่วนยอดรอบที่ไม่ผ่านนับการรีวิวภายในการ์ดเดิม
