# 13 — Showroom Operating Blueprint (sales only)

> Status: **draft for dealer review**, 2026-12-30. It proposes changes to Doc 04 but does not alter it; Doc 04 remains unsigned.
> Built from public sources and this project's own planning documents, not from watching your showroom. Steps, measures and recommendations are proposals until you correct them. Vendor features are the vendors' own claims, and rule texts come mostly from secondary sources read as search summaries.

As mapped here, a car sale is 17 stages worked by 20 desks. The app should hold one file per customer, give each desk its tasks, and refuse to let a car leave until every desk has cleared it.

## 1. The journey

### 1. The enquiry arrives

- **Who:** Marketing, Reception, CRM
- **Customer sees:** Calls, fills a form, sends a message, meets you at an event, or is referred by an owner.
- **Staff do:**
  - Log every enquiry with its source, including missed calls and ones that look weak
  - Check the mobile number for an existing enquiry before making a new one
  - Assign one sales consultant by rule: area, model or next in turn
  - Call back within 30 minutes (already set in your plan)
- **App keeps:** Enquiry with source, campaign, model of interest, owner and first-call time
- **Rule at this stage:** No enquiry without a source, a mobile number and an owner
- **What goes wrong today:** Leads sit in one person's WhatsApp, and two consultants chase the same buyer

### 2. The customer walks in

- **Who:** Security, Reception, Sales
- **Customer sees:** Parking, a greeting, water, a seat, and a consultant who comes quickly.
- **Staff do:**
  - Gate or reception logs the visit and party size
  - Search the mobile number: new, returning, or here for a delivery
  - Give the next free consultant from the floor queue
  - Record a visit even if the customer leaves without meeting anyone
- **App keeps:** Visit time, wait time, consultant, repeat-visit count
- **Rule at this stage:** Every visit ends with an outcome: test drive, quotation, follow-up date or lost
- **What goes wrong today:** Footfall on paper never matches enquiries in the system

### 3. Understand the need, show the car

- **Who:** Sales
- **Customer sees:** Questions about family, daily running, budget, fuel and current car. Then a walkaround of the right model.
- **Staff do:**
  - Record use, daily km, budget, fuel, decision maker, purchase date, cash or loan, old car
  - Note other brands being compared
  - Show the car, brochure, colours and what is in stock
  - Grade the enquiry hot, warm or cold by expected purchase date
- **App keeps:** Need profile, competing model, grade, expected purchase date
- **Rule at this stage:** Model, fuel, budget and purchase date filled before a quotation
- **What goes wrong today:** The consultant pitches what is in stock, and nobody knows why the sale was lost

### 4. The test drive

- **Who:** Test drive desk, Sales, Security
- **Customer sees:** A clean, fuelled or charged demo car, a planned route, at the showroom or at home.
- **Staff do:**
  - Book a slot on a demo-car calendar
  - Photograph the driving licence and check its expiry
  - Note km and fuel or charge out and in at the gate
  - Collect feedback before the customer leaves
- **App keeps:** Slot, licence, km out and in, route, feedback, demo-car cost per drive
- **Rule at this stage:** No keys without a valid licence and a gate entry
- **What goes wrong today:** Double-booked demo cars, private use of demo cars, no feedback

### 5. The old car is valued

- **Who:** Exchange, Sales, Sales manager
- **Customer sees:** A fair inspection, a clear price and how long it holds.
- **Staff do:**
  - Check RC, insurance, loan, challans, owner count, km and accident damage
  - Photograph and score the car
  - Give a price with an expiry date; the manager approves anything above the limit
  - Keep the old car's price separate from the exchange bonus on the new car
- **App keeps:** Inspection sheet, photos, offered price, expected price, validity
- **Rule at this stage:** No exchange bonus in a quotation without an evaluation record
- **What goes wrong today:** Old-car value and new-car discount get mixed, so nobody sees the true margin

### 6. Quotation and negotiation

- **Who:** Sales, Team leader, Sales manager
- **Customer sees:** One clear on-road price, line by line, on phone and paper.
- **Staff do:**
  - Build the price from the live price list, not by hand
  - Show optional items as optional: accessories, extended warranty, maintenance plan
  - Send discount requests up the approval ladder
  - Keep every version, with a valid-until date
- **App keeps:** Quotation versions, scheme used, discount asked and given, approver, margin
- **Rule at this stage:** A discount above the person's limit cannot be sent until approved
- **What goes wrong today:** Verbal promises that surface on delivery day

### 7. Follow-up until yes or no

- **Who:** Sales, Team leader, CRM
- **Customer sees:** Useful calls at the agreed time, not random reminders.
- **Staff do:**
  - Every open enquiry has a next action and date
  - Missed follow-ups rise to the team leader, then the manager
  - CRM calls a sample to check the visit and test drive really happened
  - Closing as lost needs a reason and a manager's check
- **App keeps:** Calls and notes, next date, lost reason, brand lost to
- **Rule at this stage:** No open enquiry without a next date
- **What goes wrong today:** Follow-ups marked done without a call

### 8. Booking and documents

- **Who:** Sales, Cashier, Back office
- **Customer sees:** A written order with model, colour, price, expected delivery, refund terms and a receipt with a booking number.
- **Staff do:**
  - Take PAN, address proof, photo, GST number and loan preference
  - Take the booking amount through a receipt, never by hand
  - Freeze the quotation version and state the price rule if prices change
  - Customer accepts the terms by signature or OTP
- **App keeps:** Order form, document checklist, receipt, frozen deal, promised date
- **Rule at this stage:** No booking without a receipt, an approved deal and signed terms
- **What goes wrong today:** No booking ID, or the price changes after booking. Tata buyers report both

### 9. A car is allotted

- **Who:** Stock and yard, Sales manager
- **Customer sees:** An honest date, then news that a specific car is theirs.
- **Staff do:**
  - Match model, variant and colour to the oldest free car
  - If none, join a visible waiting list and order from the factory
  - Swapping a chassis number needs a reason and approval
  - Inspect every car on arrival and note transit damage
- **App keeps:** Chassis number, age in stock, location, key number, waiting position, swap history
- **Rule at this stage:** One car, one booking. Allotment lapses if payment is late
- **What goes wrong today:** Queue jumping, old stock sold without telling the buyer, lost keys

### 10. Loan, or own funds

- **Who:** Finance desk, Accounts
- **Customer sees:** Two or three loan offers compared, one list of papers, regular status.
- **Staff do:**
  - Collect papers once and share them with chosen banks
  - Track login, query, sanction, delivery order and disbursal
  - Collect the customer's own share
  - Track the dealer's commission from each bank, car by car
- **App keeps:** Bank, amount, rate, tenure, status dates, delivery order, bank reference, commission due
- **Rule at this stage:** Loan cases need a delivery order and the customer's share before invoice
- **What goes wrong today:** Car delivered on a promise, bank money arrives late or short

### 11. Pre-delivery inspection

- **Who:** PDI, Sales
- **Customer sees:** A chance to see the actual car before paying in full.
- **Staff do:**
  - Run a photo checklist: body, glass, tyres, battery, electricals, fluids, software, kit
  - Log defects, repair, then inspect again
  - Invite the customer to view the car and confirm the chassis number
  - Do a short final check on delivery morning
- **App keeps:** Checklist, photos, defects, inspector, customer's acceptance
- **Rule at this stage:** No invoice while a defect is open
- **What goes wrong today:** Defects found by the customer at delivery

### 12. Full payment and invoice

- **Who:** Cashier, Accounts, Back office
- **Customer sees:** A clear balance, receipts for every payment, and an invoice that matches the quotation.
- **Staff do:**
  - Match each payment to the bank statement
  - Compare invoice with the approved deal, line by line
  - Collect TCS where it applies
  - Give credit for old car, booking amount and scheme
- **App keeps:** Customer ledger, receipts, invoice, TCS, difference report
- **Rule at this stage:** Money counts only when Accounts sees it in the bank
- **What goes wrong today:** Fake payment screenshots, bounced cheques, discounts nobody approved

### 13. Insurance

- **Who:** Insurance desk
- **Customer sees:** Quotes from more than one insurer, a clear explanation, and the policy.
- **Staff do:**
  - Show several insurers and accept an outside policy
  - Check name, chassis and engine number and lender name
  - Issue the policy before registration
  - Set the renewal reminder
- **App keeps:** Quotes shown, customer's choice, policy, premium, commission, renewal date
- **Rule at this stage:** No registration file without a valid policy
- **What goes wrong today:** Spelling or chassis mistakes that stop registration

### 14. Registration, tax and plates

- **Who:** RTO desk
- **Customer sees:** The number, the plates, the FASTag and a date for the RC.
- **Staff do:**
  - File on Vahan with invoice, insurance, ID and address proof
  - Handle choice numbers before filing
  - Pay road tax and fees, and keep the receipt
  - Order, receive and fit the high-security plates
- **App keeps:** Application number, tax receipt, registration number, plate status, FASTag, RC handover
- **Rule at this stage:** No car leaves without registration and plates
- **What goes wrong today:** Files returned for one wrong document, with nobody chasing

### 15. Accessories fitted

- **Who:** Accessories, Cashier
- **Customer sees:** Exactly what was ordered, fitted cleanly.
- **Staff do:**
  - Confirm the order with the customer, paid and free items apart
  - Issue parts from stock against the chassis number
  - Fit, photograph and get a quality check
  - Keep free items within the approved deal
- **App keeps:** Order, payment, parts issued, fitter, before and after photos
- **Rule at this stage:** Fitting starts only after payment or approval of free items
- **What goes wrong today:** Wrong part fitted, or free items given with no record

### 16. Final checks and delivery

- **Who:** Delivery desk, Every department, GM, Security
- **Customer sees:** A fixed time, a clean car, an unhurried explanation, a photo, and a warm goodbye.
- **Staff do:**
  - Each department clears the car in the app
  - Book the delivery bay and confirm the time the day before
  - Explain features, warranty, first service, app and emergency number
  - Hand over keys, papers and kit against a signed list
  - GM confirms, gate pass prints, guard scans it out
- **App keeps:** Clearances, slot, handover list, signature, photo, gate-out time
- **Rule at this stage:** Gate pass only when every department has cleared
- **What goes wrong today:** A ten-minute wait becomes hours because one paper is missing

### 17. After delivery

- **Who:** CRM, Sales, RTO desk, Finance desk
- **Customer sees:** A call the next day, the RC when it arrives, and help if something is wrong.
- **Staff do:**
  - Call within 24 hours, again in the first week, and after about a month
  - Open a complaint with an owner and a due date
  - Hand over pending RC, second key or accessories
  - Ask happy customers for a review and a referral
  - Hand the customer to the service team. The app stops here
- **App keeps:** Call results, satisfaction score, complaints, pending items, referrals
- **Rule at this stage:** The file closes only when nothing is pending
- **What goes wrong today:** The customer hears from nobody until service is due

## 2. Departments

| Desk | Job | Daily work | Measured by | Current plan |
|---|---|---|---|---|
| Reception | First face and first record | Greets, logs visits and calls, runs the floor queue | Wait time, visits logged | In plan |
| Sales consultants | Own the customer from first call to delivery | Follow-ups, demos, drives, quotations, bookings, delivery | Calls on time, drives, bookings, deliveries | In plan |
| Team leaders | Run 5 to 8 consultants | Morning review, joint closing, small approvals, missed follow-ups | Team conversion, overdue work | In plan |
| EV and PV managers, GM | Targets, stock mix, approvals | Approvals, forecast, ageing stock, stuck deliveries, final delivery sign-off | Retail against target, margin, stock days | In plan |
| Marketing and digital | Bring enquiries in | Campaigns, events, portals, social pages | Cost per enquiry and per sale | Missing |
| Test drive desk | Demo cars and drivers | Calendar, licence checks, fuel, charging, cleaning, km log | Drives per car, private km | In plan |
| Exchange desk | Buys or places old cars | Evaluation, price, papers, ownership transfer | Offers accepted, unsold old cars, transfer pending | Missing |
| Finance desk | Loans | Files to banks, status, delivery orders, bank commission | Approval time, money outstanding | Thin in plan |
| Insurance desk | Policies | Quotes, issue, corrections, renewals | Policy errors, renewals | Missing |
| Cashier | Takes money | Receipts, daily cash and bank closing, refunds paid | Daily difference must be zero | In plan |
| Accounts | Confirms money, tax and books | Bank matching, invoice checks, TCS, factory claims, commissions, refunds | Unmatched payments, claims outstanding | In plan |
| Back office and billing | Paper and DMS entry | Booking files, invoices, entry in Tata's system | Files complete first time | Missing |
| Stock and yard | Every car, key and location | Receive cars, inspect, move, park, battery care, stock count | Cars over 60 and 90 days, damage | Missing |
| PDI | Car is fit to deliver | Checklist, repairs, final check | Defects found after PDI | In plan |
| Accessories | Sells and fits | Orders, parts stock, fitting | Accessory sale per car, refits | In plan |
| RTO desk | Registration | Vahan files, tax, plates, RC, choice numbers | Days to number, files returned | Missing |
| Delivery desk | The handover | Slots, bay, car ready, papers, ceremony | On-time deliveries | Missing |
| CRM and customer care | The customer's voice | Check calls, feedback calls, complaints | Satisfaction, complaint age | Missing |
| Security and drivers | The gate | Cars out and in, demo km, gate passes | Cars out without a pass: zero | Missing |
| HR and admin | People | Attendance, joining, leaving, targets, incentives, access removed on exit | Incentive disputes | Missing |

## 3. The showroom day

| When | What happens |
|---|---|
| Opening | Attendance, demo cars and display cars checked, cash float opened, today's deliveries confirmed |
| Morning meeting | Yesterday's enquiries, drives and bookings. Today's hot customers, overdue calls and deliveries, by team |
| Through the day | Visits, follow-ups, approvals, bank queries, RTO files, PDI and fitting, each on the owner's task list |
| Closing | Cash and bank matched, demo cars and keys counted, tomorrow's drives and deliveries confirmed, open visits closed |
| Weekly | Ageing stock, lost reasons, pending registrations, bank money and factory claims outstanding |
| Month end | Retail against target, scheme claims filed, incentives calculated, stock physically counted |

## 4. When things go off track

| Event | What the app must do |
|---|---|
| Booking cancelled | Reason, manager check, car released, refund due date, refund paid to the same bank account |
| Prices or schemes change after booking | The frozen deal shows which price applies; any change needs approval and the customer's consent |
| Loan rejected | Move to another bank or own funds; the car hold gets a new expiry date |
| Car damaged in transit or yard | Photos, insurance claim, repair record; decide whether to tell the buyer or change the car |
| Customer wants another colour or variant | New quotation version, old car released, queue place decided by rule |
| Payment bounces or is disputed | Every later step stops until Accounts clears it |
| Buyer is a company or taxi operator | GST details, authorised signatory, different tax and registration papers |
| Name on papers differs | Correct before insurance; the same name must run through invoice, policy, loan and RC |
| Staff member leaves | Their open customers move to someone else the same day and their login closes |
| Delivery postponed | New slot, reason recorded, customer told by a named person |

## 5. Rules the app must enforce

| Rule | What it says | In the app | How sure | Sources |
|---|---|---|---|---|
| GST on cars | 18% for petrol and CNG up to 1,200 cc and diesel up to 1,500 cc, all within 4 metres. 40% above that. EVs 5%. No cess. | Tax rates sit in a dated table. The 28% in this repo's sample code is out of date. | Consistent across sources | [Busy](https://busy.in/gst-rates/car/), [Axis Bank](https://www.axis.bank.in/blogs/taxation/gst-on-cars) |
| TCS | 1% on the full price when it is above ₹10 lakh, now under section 394 of the Income-tax Act, 2025. | Added automatically, with certificate (Form 133) and quarterly return (Form 143) lists. | Sources disagree on whether the ₹10 lakh includes GST. Ask your CA | [CSM & Co](https://csmllp.in/tds-and-tcs-compliance-under-the-income-tax-act-2025-tcs-rates-due-dates-quarterly-statements-pan-rule-and-late-fee-tax-year-2026-27/), [Taxaj](https://www.taxaj.com/learn/tcs-on-sale-of-motor-vehicle-above-10-lakh-seller-compliance/) |
| PAN | Needed for a vehicle above ₹5 lakh from April 2026. One source says the no-PAN declaration, Form 97, is not accepted for these. | Booking cannot complete without PAN above the limit. | Ask your CA to confirm | [TaxGst.in](https://taxgst.in/pan-rule-159-form-97-transactions/), [TaxGuru](https://taxguru.in/income-tax/income-tax-form-nos-97-98-erstwhile-form-nos-60n-61n.html) |
| Cash | Do not accept ₹2 lakh or more in cash from one person in a day, or for one deal. The penalty equals the amount. | Cashier screen adds up cash per deal and blocks at the limit. | Consistent across sources | [RegisterKaro](https://www.registerkaro.in/post/section-269st-understanding-cash-transaction-limit-in-india), [Coraa](https://coraa.ai/university/cash-transaction-compliance-checker) |
| Insurance choice | A dealer must offer several insurers and cannot force one. | Stores the quotes shown and the customer's choice. | From the 2017 guidelines. New rules were proposed in September 2026 | [Cyril Amarchand](https://corporate.cyrilamarchandblogs.com/2024/01/forceful-selling-of-insurance-by-automobile-dealers-call-for-regulation/), [Vinod Kothari](https://vinodkothari.com/wp-content/uploads/2026/09/Insurance-Commission-3.pdf) |
| Registration before delivery | A dealer may not hand over a car without temporary or permanent registration. | Gate pass blocked until the number is recorded. | From a state transport page. Confirm with Jaipur RTO | [Haryana Transport](https://haryanatransport.gov.in/en/content/trade-certificate) |
| Number plates | New cars must have high-security plates fitted before leaving. | Plate fitting, with a photo, is a delivery check. | Confirm with Jaipur RTO | [PIB](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1988568&reg=3&lang=2), [Puducherry Transport](https://transport.py.gov.in/sites/default/files/All-PDF/HSRP-SOP-11-07-2024-FINAL.pdf) |
| Rajasthan road tax | Depends on engine size and price, plus surcharge and green tax. EVs are widely reported as exempt. | Rates typed in by your RTO desk with a start date. The app must not guess them. | Published rates conflict. Get them from Jaipur RTO | [MyCarHelpline](https://www.mycarhelpline.com/index.php?option=com_forms&view=pages&layout=rtorajasthan&Itemid=468), [Spinny](https://www.spinny.com/blog/road-tax-in-rajasthan-calculation-applicability-payment-methods-more/) |
| Customer data | The main duties of the data protection rules start in mid-May 2027: notice, security, breach reporting and deletion. | Consent recorded at enquiry, Aadhaar masked, documents visible only to those who need them, deletion dates. | Consistent across sources | [MirvoLegal](https://www.mirvolegal.com/insights/dpdp-rules-2025-compliance-timeline/) |

## 6. What to take from existing products

| Product | What it does | What we take | Sources |
|---|---|---|---|
| Tata's own dealer system (Siebel) | The factory's system for sales and service at Tata dealers. | It stays. Your app runs beside it and must avoid typing the same thing twice. | [Oracle](https://docs.oracle.com/cd/G15000_01/SiebelInfoPortal/tata_motors.html) |
| AUTO-VYN (Jaipur) | Three-level discount approval checked again at delivery, demo-car km at the gate, bank commission tracked per car. | Copy all three. They stop the most common leaks. | [Features](https://autovyn.com/industries/car-dealerships), [For owners](https://autovyn.com/for/owners) |
| DealerSetu | Links sales, stock, accounts, loan, insurance, RTO and delivery. Holds the gate pass until money is cleared. | One file per customer, with the gate pass as the final lock. | [DealerSetu](https://dealersetu.com/) |
| Cyepro | Pulls leads from CarDekho, CarWale and Meta. Tracks registration and sends WhatsApp updates. | Automatic lead capture and customer status messages. | [Cyepro](https://www.cyepro.com/automotive-crm) |
| AutoSherpa | Dealer CRM with insurance renewals. | Renewal reminders start on delivery day. | [Groweon](https://www.groweon.com/blog/best-automobile-crm-india-dealerships-2026/) |
| Tekion, VinSolutions (US) | One login and one record across every department, with automatic follow-up. | One shared record. No department keeps its own copy. | [Tekion](https://tekion.com/), [CRM comparison](https://www.dealflo.tech/guides/best-automotive-crm) |

## 7. Gaps in the current plan (Docs 01–04)

| Today | Proposal |
|---|---|
| Insurance, registration and plates are only amounts in the price | Give each its own stage, owner and delivery check |
| Old-car evaluation and document checks are left out of version 1 | Bring both in. Exchange bonuses and PAN depend on them |
| Inspection comes after payment and accessories | Inspect before invoice, then a short final check on delivery day |
| No invoice, refund or after-delivery steps | Add all three. They are where disputes and lost referrals start |
| Six departments clear a delivery | Make it eight by adding insurance and registration |
| 13 roles, with eleven of the 20 desks missing or thin | Add the roles. In a small team one person can hold several |

## 8. Build order

| Phase | Includes | Result |
|---|---|---|
| Enquiry to quotation | Logins and roles, task list for each person, reception, enquiries, follow-ups, test drives, price list, quotations, discount approvals | Sales floor stops using paper and personal WhatsApp |
| Booking, money and stock | Documents, booking, receipts, bank matching, stock and keys, allotment, waiting list, loans, old cars, cancellations and refunds | Every rupee and every car has an owner |
| Invoice to delivery | PDI, invoice check, insurance, registration, plates, accessories, clearances, gate pass, handover | No car leaves with something pending |
| After delivery and control | Feedback calls, complaints, targets, incentives, bank commission, factory claims, owner dashboards, attendance | You run the showroom from one screen |

## 9. Decisions for the dealer

| # | Question | Recommendation | Doc 04 |
|---|---|---|---|
| 1 | How much discount can a consultant, team leader and manager each give? | Three levels. An earlier plan used ₹5,000, ₹20,000 and ₹50,000. Give me your real figures | CONFIRM-1 |
| 2 | Does the ₹10 lakh TCS limit include GST? | Your CA decides. 1% on the full price is otherwise confirmed | CONFIRM-2 |
| 3 | Are customer documents collected in the app from day one? | Yes | CONFIRM-3 |
| 4 | Is old-car evaluation in the first full version? | Yes. Do you keep and resell old cars, or pass them to a partner? | CONFIRM-4 |
| 5 | Is PDI a full checklist or only pass and fail? | Full checklist with photos | CONFIRM-5 |
| 6 | Can the owner do everything the GM can? | Yes, plus see every change | CONFIRM-6 |
| 7 | Which banks do you use, and may a car leave before the loan money arrives? | Only with the bank's delivery order and GM approval | CONFIRM-7 |
| 8 | Do insurance and registration also have to clear a delivery? | Yes, making eight checks | New |
| 9 | What are your refund rules when a booking is cancelled? | Written terms on the order form, with a fixed number of days | New |
| 10 | Which steps do you already enter in Tata's system, and can you export from it? | Export stock and bookings daily, and type nothing twice | New |
| 11 | How many staff, branches and cars a month, and who covers more than one desk? | Needed to set up roles and tasks | New |
| 12 | English only, or Hindi too? | Both, switchable by each person | New |

## 10. Other sources

- Departments, step order and daily routine: [Team-BHP: a salesman's life](https://www.team-bhp.com/forum/indian-car-scene/191833-behind-scenes-salesmans-life-car-dealership.html), [Team-BHP: after you book](https://www.team-bhp.com/forum/indian-car-scene/168021-what-happens-after-you-book-car-3.html)
- Tata buyer complaints: [Tiago, Chennai](https://www.team-bhp.com/forum/indian-car-dealerships/217773-tata-tiago-buying-experience-lakshmi-tata-omr-chennai.html), [Tiago, Mumbai](https://www.team-bhp.com/forum/indian-car-dealerships/234298-nightmarish-tata-tiago-booking-experience-wasan-motors-mumbai-4.html), [Nexon EV Max](https://www.team-bhp.com/news/my-experience-bringing-home-tata-nexon-ev-max), [Sierra](https://www.team-bhp.com/news/brought-home-tata-sierra-tgdi-booking-delivery-first-impressions)
- Stock levels: [Business Standard](https://www.business-standard.com/industry/auto/auto-dealers-warn-high-inventories-financing-costs-may-hit-demand-126110600354_1.html)
