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

### Test a sales channel before building

Compare a pilot with assisted sales and a self-service pilot on customer access, willingness to pay, time spent selling, acquisition cost, expected repeat contribution and the reachable market. Before the experiment, name who sells, choose the lowest-cost way to test the channel with a timebox and stop rule, and commit those assumptions. Use `null` for measurements you lack. Record forecasts as `reported` and keep observed results in an anonymized source.

For a paid experiment, add the optional `goToMarket` object at the top level of the decision JSON. Suppose repair shops are considering a paid CSV export pilot. Compare these fictional assumptions before collecting results.

| What to compare | Founder-assisted sales | Self-service sales |
| --- | --- | --- |
| Access to buyers | The founder contacts shop managers through a trade directory | Shop managers find a paid offer on a repair association's website |
| Willingness to pay | Hypothesis of two paying shops from ten contacts at 200 THB per month | Hypothesis of one paying shop from ten qualified visits at the same price |
| Selling time and cost | 60 minutes at 300 THB per hour and 100 THB cash, estimated CAC of 200 THB | 90 minutes to prepare the offer at the same rate and zero cash, estimated CAC of 450 THB |
| Repeat contribution | Estimated 250 THB per customer over three months after delivery and support | Estimated 300 THB over three months if fewer support requests offset the same delivery costs |
| Reachable market | Limited to listed shops the founder can contact | Potentially more shops if qualified traffic grows, with traffic still unmeasured |

The assisted pilot has the lower estimated total acquisition cost (400 versus 450 THB). Before collecting results, commit a seven-day test to offer a CSV manually to at most ten directory shops, use no more than 100 THB or 60 minutes of selling time, and aim for two new paying shops that request a second export. Stop if either budget ceiling is reached before meeting the target, the seven days end without meeting it, or manual delivery delays a repair handoff. Record the seller and channel in `goToMarket` with unmeasured inputs as `null`. Keep the forecasts above in the experiment notes.

In this fictional result, the assisted pilot meets the target without triggering a stop. The observed acquisition fields replace the estimates. The three-month contribution still depends on the stated assumptions about repeat use and support cost.

```json
{
  "goToMarket": {
    "seller": "Founder",
    "channel": "Trade directory",
    "unit": "THB",
    "horizon": "Three months",
    "requiresSelfService": false,
    "selfService": false,
    "evidence": {
      "status": "observed",
      "note": "Two shops from the directory paid for the pilot.",
      "source": "Anonymized pilot tally"
    },
    "cash": 100,
    "minutes": 60,
    "hourlyRate": 300,
    "customers": 2,
    "contribution": 250
  }
}
```

Keep the monetary unit and cohort consistent. Count time and cash spent on prospects who did not buy. Divide total acquisition cost, including labor, by new paying customers to get CAC. Here, CAC is 200 THB. Contribution is 250 THB per customer over the stated period after variable delivery and support costs, before acquisition. The difference excludes fixed costs and cannot establish overall profitability.

Choose `iterate` to test an unobserved channel or a different sales process, or `stop` when warranted. For `build`, the checker requires observed acquisition, measured inputs, a positive paying customer count, known self-service outcome, and contribution strictly above CAC. Set `requiresSelfService` to true if the model depends on customers buying without human selling. Then the experiment must show they can. The same check runs during verification and when SAF checks whether a dependent build can start.

### Link the build and record the owner's choice

Add the discovery ID to the build card's dependencies. Use a filename without commas for the decision so the approval command can address it.

```yaml
kind: build
depends: [T-M1-01]
```

If the discovery concludes `iterate` or `stop`, or the evidence misses the threshold, run a new experiment or drop the build. A follow-up discovery can depend on the earlier experiment. Link a build based on the new result to the follow-up discovery. Unrelated work remains eligible.

When verification has passed with `build` and the owner explicitly approves the evidence and slice, record the decision from the main folder. Replace the quoted example with the owner's actual words and commit the approval file the command prints. `--pick build` is the decision. A milestone Go leaves this file approval outstanding.

```sh
npm run task:approve -- T-M1-01 --files docs/discovery/repair-export.json --pick build --said "<owner words>"
```

If the decision file moves, update `decision_output`, `output` and `touch` together. Restore an accidentally removed declaration. For changed evidence, restart the passed discovery and verify the current bytes again. Show the changes to the owner and record a fresh approval. If verify reports an older approval on the edited file, record the fresh approval after the owner agrees, then rerun verify. Both checks must pass before a dependent build can start, resume or merge.

```sh
npm run task:start -- T-M1-01 --restart
npm run task:verify -- T-M1-01
npm run task:next -- --parallel
```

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

### ทดสอบช่องทางขายก่อนสร้าง

เปรียบเทียบการทดลองแบบมีคนช่วยขายกับแบบลูกค้าซื้อเอง ดูการเข้าถึงลูกค้า ความเต็มใจจ่าย เวลาที่ใช้ขาย ต้นทุนการได้ลูกค้า กำไรส่วนเกินที่คาดว่าจะเกิดซ้ำ และขนาดตลาดที่เข้าถึงได้ ก่อนทดลองให้ระบุว่าใครขาย เลือกวิธีทดสอบช่องทางที่ต้นทุนต่ำที่สุด กำหนดกรอบเวลาและเงื่อนไขหยุด แล้วบันทึกสมมติฐานลง Git ใส่ `null` ในช่องที่ยังวัดไม่ได้ ใช้ `reported` สำหรับตัวเลขคาดการณ์ และอ้างแหล่งข้อมูลที่ไม่ระบุตัวบุคคลสำหรับผลที่สังเกตได้จริง

ถ้าเป็นการทดลองแบบเก็บเงิน ให้เพิ่มออบเจ็กต์เสริม `goToMarket` ที่ระดับบนสุดของไฟล์ JSON ผลสำรวจ สมมติว่ากำลังทดสอบการขายบริการส่งออก CSV ให้ร้านซ่อม เปรียบเทียบสมมติฐานต่อไปนี้ก่อนเก็บผล

| เกณฑ์เปรียบเทียบ | ผู้ก่อตั้งช่วยขาย | ลูกค้าซื้อเอง |
| --- | --- | --- |
| การเข้าถึงผู้ซื้อ | ผู้ก่อตั้งติดต่อผู้จัดการร้านจากทำเนียบธุรกิจ | ผู้จัดการร้านพบข้อเสนอแบบเก็บเงินบนเว็บของสมาคมร้านซ่อม |
| ความเต็มใจจ่าย | คาดว่าจากสิบร้านที่ติดต่อจะมีสองร้านจ่าย 200 บาทต่อเดือน | คาดว่าจากสิบร้านที่ตรงกลุ่มและเข้าเว็บจะมีหนึ่งร้านจ่ายราคาเดียวกัน |
| เวลาและต้นทุนการขาย | ใช้ 60 นาทีในอัตรา 300 บาทต่อชั่วโมง และเงินสด 100 บาท ประมาณการ CAC ที่ 200 บาท | ใช้ 90 นาทีเตรียมข้อเสนอในอัตราเดียวกันและไม่ใช้เงินสด ประมาณการ CAC ที่ 450 บาท |
| กำไรส่วนเกินที่คาดว่าจะเกิดซ้ำ | ประมาณ 250 บาทต่อลูกค้าในสามเดือนหลังหักต้นทุนส่งมอบและช่วยเหลือ | ประมาณ 300 บาทในสามเดือนหากคำขอความช่วยเหลือลดลงและต้นทุนส่งมอบเท่าเดิม |
| ขนาดตลาดที่เข้าถึงได้ | จำกัดตามจำนวนร้านในทำเนียบที่ผู้ก่อตั้งติดต่อไหว | อาจเข้าถึงร้านได้มากขึ้นหากมีผู้เข้าชมตรงกลุ่มเพิ่ม ขณะนี้ยังไม่ได้วัดจำนวน |

แบบมีคนช่วยขายมีต้นทุนการหาลูกค้ารวมตามคาดการณ์ต่ำกว่า (400 เทียบกับ 450 บาท) ก่อนเก็บผลให้ commit แผนทดลองเจ็ดวัน เสนอทำ CSV ด้วยมือให้ไม่เกินสิบร้านจากทำเนียบ จำกัดเงินสดไม่เกิน 100 บาทและเวลาขายไม่เกิน 60 นาที ตั้งเป้าให้ร้านใหม่สองร้านจ่ายเงินและกลับมาขอส่งออกอีกครั้ง หยุดถ้าแตะเพดานงบหรือเวลาแล้วยังไม่ถึงเป้า ครบเจ็ดวันแล้วยังไม่ถึงเป้า หรือการทำไฟล์ทำให้ส่งต่องานซ่อมช้าลง ระบุผู้ขายและช่องทางใน `goToMarket` ใส่ `null` ในช่องที่ยังไม่ได้วัด และเก็บตัวเลขคาดการณ์ไว้ในบันทึกการทดลอง

ในผลสมมตินี้ การทดลองแบบมีคนช่วยขายถึงเป้าโดยไม่เข้าเงื่อนไขหยุด ใช้ค่าที่วัดได้จริงแทนค่าคาดการณ์สำหรับการหาลูกค้า ส่วนกำไรส่วนเกินในสามเดือนยังขึ้นกับสมมติฐานการใช้ซ้ำและต้นทุนช่วยเหลือ

```json
{
  "goToMarket": {
    "seller": "ผู้ก่อตั้ง",
    "channel": "ทำเนียบธุรกิจ",
    "unit": "บาท",
    "horizon": "สามเดือน",
    "requiresSelfService": false,
    "selfService": false,
    "evidence": {
      "status": "observed",
      "note": "ร้านสองแห่งจากทำเนียบจ่ายเงินเพื่อทดลองใช้",
      "source": "สรุปผลทดลองที่ไม่ระบุตัวบุคคล"
    },
    "cash": 100,
    "minutes": 60,
    "hourlyRate": 300,
    "customers": 2,
    "contribution": 250
  }
}
```

ใช้หน่วยเงินและกลุ่มลูกค้าชุดเดียวกัน นับทั้งเงินและเวลาที่ใช้กับผู้สนใจที่ยังไม่ซื้อ หารต้นทุนการหาลูกค้ารวมค่าแรงด้วยจำนวนลูกค้าใหม่ที่จ่ายเงิน จะได้ต้นทุนต่อรายหรือ CAC ในตัวอย่างนี้เท่ากับ 200 บาท กำไรส่วนเกินต่อลูกค้าเท่ากับ 250 บาทในช่วงที่กำหนด โดยหักต้นทุนผันแปรด้านส่งมอบและช่วยเหลือแล้ว ส่วนต่างยังไม่รวมต้นทุนคงที่ จึงใช้สรุปกำไรทั้งธุรกิจไม่ได้

เลือก `iterate` เพื่อทดสอบช่องทางที่ยังไม่มีหลักฐานหรือวิธีขายแบบอื่น หรือเลือก `stop` เมื่อมีเหตุผล ส่วน `build` ต้องมีหลักฐานว่าได้ลูกค้าจริง มีข้อมูลที่วัดครบ มีลูกค้าใหม่จ่ายอย่างน้อยหนึ่งราย ทราบว่าลูกค้าซื้อเองได้หรือไม่ และมีกำไรส่วนเกินต่อลูกค้าสูงกว่า CAC ถ้าธุรกิจต้องให้ลูกค้าซื้อได้เองโดยไม่มีคนช่วยขาย ให้ตั้ง `requiresSelfService` เป็น true และทดสอบว่าลูกค้าซื้อเองได้จริง SAF ตรวจเกณฑ์เดียวกันตอน verify และตอนตรวจว่างานสร้างที่ผูกกับผลสำรวจเริ่มได้หรือไม่

### เชื่อมการ์ดสร้างงานและบันทึกคำอนุมัติของเจ้าของงาน

เพิ่มรหัสการ์ดสำรวจในรายการงานที่การ์ดสร้างงานต้องรอ ตั้งชื่อไฟล์ผลโดยไม่มีจุลภาคเพื่อให้คำสั่งอนุมัติระบุไฟล์ได้

```yaml
kind: build
depends: [T-M1-01]
```

ถ้าผลเป็น `iterate` หรือ `stop` หรือหลักฐานไม่ถึงเป้า ให้ทดลองใหม่หรือยกเลิกการสร้างฟีเจอร์ การ์ดสำรวจรอบใหม่สามารถรอการ์ดสำรวจเดิมได้ ถ้าจะสร้างจากผลรอบใหม่ ให้การ์ดสร้างงานระบุการ์ดสำรวจรอบใหม่ใน `depends` งานที่ไม่เกี่ยวข้องยังเริ่มได้

เมื่อการ์ดสำรวจตรวจผ่านด้วยผล `build` และเจ้าของงานอนุมัติหลักฐานและขอบเขตงานอย่างชัดเจน ให้บันทึกจากโฟลเดอร์หลัก แทนที่ข้อความตัวอย่างในเครื่องหมายคำพูดด้วยคำพูดจริงของเจ้าของงาน แล้ว commit ไฟล์อนุมัติที่คำสั่งแสดง `--pick build` คือผลที่เลือก การบอกให้เริ่ม milestone ยังไม่ได้อนุมัติไฟล์นี้

```sh
npm run task:approve -- T-M1-01 --files docs/discovery/repair-export.json --pick build --said "<คำพูดของเจ้าของงาน>"
```

ถ้าย้ายไฟล์ผล ให้แก้ `decision_output`, `output` และ `touch` พร้อมกัน ถ้าเผลอลบการประกาศ ให้คืนค่าเดิม เมื่อหลักฐานเปลี่ยน ให้เริ่มการ์ดสำรวจที่เคยผ่านใหม่และตรวจไฟล์ปัจจุบันอีกครั้ง แสดงส่วนที่เปลี่ยนให้เจ้าของงานเห็นและบันทึกคำอนุมัติใหม่ ถ้า verify แจ้งว่าไฟล์ที่แก้เคยได้รับอนุมัติ ให้รอเจ้าของงานตกลงก่อนบันทึกคำอนุมัติใหม่ แล้วรัน verify อีกครั้ง การ์ดสร้างงานจะเริ่ม เปิดเลนที่พักไว้ หรือรวมงานได้เมื่อผ่านทั้งการตรวจและการอนุมัติ

```sh
npm run task:start -- T-M1-01 --restart
npm run task:verify -- T-M1-01
npm run task:next -- --parallel
```
