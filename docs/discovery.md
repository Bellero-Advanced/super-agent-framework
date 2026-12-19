# Check a discovery decision

## English

Before testing demand, add these fields to your discovery card and merge the file path into any existing `output` and `touch` lists.

```yaml
kind: discovery
decision_output: docs/discovery/repair-export.json
output:
  - docs/discovery/repair-export.json
touch:
  - docs/discovery/repair-export.json
```

Commit the following experiment in `docs/discovery/repair-export.json` before collecting results. This example and the results below are fictional.

```json
{
  "experiment": {
    "test": "Deliver a CSV by hand when a coordinator requests one.",
    "metric": "Number of coordinators who request a second export in seven days",
    "threshold": 2,
    "timebox": "Seven days",
    "stopRule": "Stop if a manual export delays a repair handoff.",
    "paid": true
  }
}
```

After the experiment, keep the predeclared fields, add `observed` and `stopTriggered`, and complete the decision. Record the count as `null` when you don't know it. In this fictional example, two coordinators came back. The next experiment tests whether they will pay.

```json
{
  "segment": "Coordinators at independent bicycle repair shops",
  "pain": "Every week, coordinators copy open repairs by hand for the shift handoff.",
  "currentAlternative": "Copy rows from a shared spreadsheet",
  "uncertainty": "Whether shop managers will pay for an export",
  "contradictions": "No conflicting observations in the seven-day pilot",
  "smallestSlice": "One CSV preset for open repairs",
  "nonGoals": "Scheduled exports or custom columns",
  "experiment": {
    "test": "Deliver a CSV by hand when a coordinator requests one.",
    "metric": "Number of coordinators who request a second export in seven days",
    "threshold": 2,
    "timebox": "Seven days",
    "stopRule": "Stop if a manual export delays a repair handoff.",
    "paid": true,
    "observed": 2,
    "stopTriggered": false
  },
  "use": {
    "status": "observed",
    "note": "Two coordinators requested a second CSV.",
    "source": "Anonymized request tally, week 1"
  },
  "payment": {
    "status": "unknown",
    "note": "The pilot was free and we made no paid offer."
  },
  "decision": "iterate",
  "reason": "The return-use target was met. Payment is still unknown.",
  "nextStep": "Offer a one-week paid pilot and check whether a manager makes a binding paid commitment."
}
```

Run the read-only check from the project root, using your discovery card ID.

```sh
node tools/saf/bin/discovery.mjs T-M1-01
```

`iterate` is a valid result. Changing just the decision to `build` fails on `payment.status`. If a fictional follow-up pilot produces a binding paid commitment, these are the fields that change in a supported build result for the same proposal. Commit the follow-up experiment before collecting its results and keep its predeclared fields with the result.

```json
{
  "payment": {
    "status": "observed",
    "note": "One shop manager signed a binding agreement for a paid pilot.",
    "source": "Anonymized paid pilot agreement summary"
  },
  "decision": "build",
  "uncertainty": "Whether additional shops will pay after the pilot",
  "reason": "The repeat-use target was met, one manager made a binding paid commitment, and the stop rule was not triggered.",
  "nextStep": "Build the single CSV preset for open repairs."
}
```

Describe interviews, praise and stated intent as `reported`. Use an anonymized source for `reported` or `observed` signals. Explain `unknown` in the signal's note. Choose `stop` if the stop rule was triggered and record what would justify reconsidering in `nextStep`. If the card has an Outcome line, start it with `build`, `iterate`, or `stop` to match the decision. For `stop`, `do not build` also works. Verification checks the same fields and records the checked file path and SHA-256 digest when it passes.

## ภาษาไทย

ก่อนทดสอบความต้องการ ให้เพิ่มข้อมูลต่อไปนี้ในการ์ดสำรวจ ถ้ามีรายการ `output` และ `touch` อยู่แล้ว ให้เพิ่มพาธไฟล์ในรายการเดิม

```yaml
kind: discovery
decision_output: docs/discovery/repair-export.json
output:
  - docs/discovery/repair-export.json
touch:
  - docs/discovery/repair-export.json
```

เขียนแผนทดลองลงใน `docs/discovery/repair-export.json` แล้ว commit ก่อนเก็บผล ตัวอย่างและผลการทดลองด้านล่างเป็นเรื่องสมมติ

```json
{
  "experiment": {
    "test": "ทำไฟล์ CSV ให้ด้วยมือเมื่อผู้ประสานงานขอ",
    "metric": "จำนวนผู้ประสานงานที่ขอไฟล์ครั้งที่สองภายในเจ็ดวัน",
    "threshold": 2,
    "timebox": "เจ็ดวัน",
    "stopRule": "หยุดถ้าการทำไฟล์ด้วยมือทำให้การส่งต่องานซ่อมล่าช้า",
    "paid": true
  }
}
```

หลังทดลอง ให้เก็บข้อมูลที่กำหนดไว้เดิม เพิ่ม `observed` และ `stopTriggered` แล้วบันทึกผลการตัดสินใจ ถ้ายังนับผลไม่ได้ ให้ใส่ `null` ในตัวอย่างสมมตินี้มีผู้ประสานงานกลับมาขอไฟล์อีกสองคน ขั้นต่อไปคือทดลองว่าร้านยอมจ่ายหรือไม่

```json
{
  "segment": "ผู้ประสานงานในร้านซ่อมจักรยานอิสระ",
  "pain": "ทุกสัปดาห์ผู้ประสานงานต้องคัดลอกรายการซ่อมค้างด้วยมือเพื่อส่งต่องาน",
  "currentAlternative": "คัดลอกแถวจากสเปรดชีตที่ใช้ร่วมกัน",
  "uncertainty": "ผู้จัดการร้านจะยอมจ่ายเพื่อส่งออกรายการหรือไม่",
  "contradictions": "ไม่พบข้อมูลขัดกันในการทดลองเจ็ดวัน",
  "smallestSlice": "ส่งออก CSV รายการซ่อมค้างรูปแบบเดียว",
  "nonGoals": "การส่งออกตามเวลาและการกำหนดคอลัมน์เอง",
  "experiment": {
    "test": "ทำไฟล์ CSV ให้ด้วยมือเมื่อผู้ประสานงานขอ",
    "metric": "จำนวนผู้ประสานงานที่ขอไฟล์ครั้งที่สองภายในเจ็ดวัน",
    "threshold": 2,
    "timebox": "เจ็ดวัน",
    "stopRule": "หยุดถ้าการทำไฟล์ด้วยมือทำให้การส่งต่องานซ่อมล่าช้า",
    "paid": true,
    "observed": 2,
    "stopTriggered": false
  },
  "use": {
    "status": "observed",
    "note": "ผู้ประสานงานสองคนขอ CSV ครั้งที่สอง",
    "source": "ยอดคำขอสัปดาห์แรกที่ไม่ระบุตัวบุคคล"
  },
  "payment": {
    "status": "unknown",
    "note": "รอบทดลองนี้ให้ใช้ฟรี และยังไม่ได้เสนอราคา"
  },
  "decision": "iterate",
  "reason": "คนกลับมาใช้ซ้ำถึงเป้า ส่วนการชำระเงินยังไม่มีข้อมูล",
  "nextStep": "เสนอรอบทดลองแบบเก็บเงินหนึ่งสัปดาห์ แล้วดูว่าผู้จัดการทำข้อตกลงชำระเงินที่มีผลผูกพันหรือไม่"
}
```

รันคำสั่งตรวจผลแบบอ่านอย่างเดียวจากโฟลเดอร์โปรเจกต์ โดยใส่รหัสการ์ดสำรวจของคุณ

```sh
node tools/saf/bin/discovery.mjs T-M1-01
```

`iterate` เป็นผลที่ตรวจผ่าน ถ้าเปลี่ยนเฉพาะผลเป็น `build` ตัวตรวจจะติดที่ `payment.status` ถ้ารอบทดลองสมมติครั้งถัดไปได้ข้อตกลงชำระเงินที่มีผลผูกพัน ให้แก้ข้อมูลส่วนนี้เพื่อบันทึกว่าหลักฐานครบสำหรับสร้างงานเดิม ก่อนเก็บผลรอบถัดไป ให้ commit แผนทดลองและเก็บข้อมูลที่กำหนดไว้กับผลรอบนั้น

```json
{
  "payment": {
    "status": "observed",
    "note": "ผู้จัดการร้านหนึ่งคนลงนามในข้อตกลงชำระเงินสำหรับรอบทดลอง",
    "source": "สรุปข้อตกลงรอบทดลองแบบเก็บเงินที่ไม่ระบุตัวบุคคล"
  },
  "decision": "build",
  "uncertainty": "ร้านอื่นจะยอมจ่ายหลังจบรอบทดลองหรือไม่",
  "reason": "มีคนกลับมาใช้ซ้ำถึงเป้า มีข้อตกลงชำระเงินที่มีผลผูกพัน และยังไม่เข้าเงื่อนไขหยุด",
  "nextStep": "ทำทางเลือกเดียวสำหรับส่งออก CSV รายการซ่อมค้าง"
}
```

ใช้ `reported` สำหรับข้อมูลจากการสัมภาษณ์ คำชม และความตั้งใจที่ผู้ใช้บอก ระบุแหล่งข้อมูลที่ไม่เปิดเผยตัวบุคคลสำหรับ `reported` และ `observed` ถ้าเป็น `unknown` ให้อธิบายในหมายเหตุ เมื่อเข้าเงื่อนไขหยุด ให้เลือก `stop` และเขียนใน `nextStep` ว่าหลักฐานอะไรจะทำให้พิจารณาอีกครั้ง ถ้าการ์ดมีบรรทัดผลที่ได้ ให้ขึ้นต้นด้วย `build`, `iterate` หรือ `stop` ให้ตรงกับผลใน JSON สำหรับ `stop` ใช้ `do not build` ได้เช่นกัน ตอน verify ระบบตรวจข้อมูลชุดเดียวกัน และเมื่อผ่านจะบันทึกพาธไฟล์ที่ตรวจพร้อมค่า SHA-256 ของไฟล์
