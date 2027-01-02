# Setting up and using AKAR DOS

## 1. Put it on a server (once, by a technical person)

1. Use a server that supports Node 22.12+ and a PostgreSQL 16 database. Turn on daily database backups.
2. Set these on the server, never in the repository:

| Setting | Value |
|---|---|
| `DATABASE_URL` | Address of the database |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | Two different random strings: run `openssl rand -hex 32` twice |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `1` if a hosting platform or reverse proxy is in front |
| `SEED_PASSWORD` | Password for the first login. Remove it after step 4 |

3. Build, using the commands in the README.
4. Run `npm run db:deploy`, then `npm run db:seed` **without** `SEED_DEMO`. This makes one login: `OWNER_01`.
5. Start with `npm run start:prod`, behind HTTPS. Run one copy of the server; more than one is not supported yet.

### On Railway

`railway.json` and the `Dockerfile` do the building, database updates and first login. Railway only needs:

1. In the same project, **Create → Database → PostgreSQL**. Turn on its backups.
2. In the app service, **Variables**:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (use the name of your database service)
   - `JWT_SECRET` and `JWT_REFRESH_SECRET`: two different random texts of 32 characters or more
   - `SEED_PASSWORD`: password for the first login, 10 characters or more
3. In the app service, **Settings**: the root directory is empty, and the branch is `main`.
4. Deploy. If a setting is missing, the deploy log says which one.
5. Sign in as `OWNER_01`, change the password, then delete `SEED_PASSWORD`.

## 2. First day (owner or GM)

1. Sign in as `OWNER_01`. Change the password: press your name at the top.
2. **Settings:** dealer name, address, GST number, bank details, terms. Check the money rules with your CA, above all TCS.
3. **Upload lists.** Choose an Excel file. The app reads the headings, finds the lists it knows and uploads them in the right order. **Excel files to fill** on the same screen are made from the lists now in the app: model, fuel, variant, year, colour, status, job and senior are chosen from dropdowns that depend on each other. Only the price list file can add a new variant or colour, and Excel asks before it accepts one.
   1. Price list, with colours, accessories, coatings and loan banks as further sheets. The columns are the dealer's own (`YEAR`, `PPL`, `Fuel`, `Variant`, `ESP`, `CONSUMER`, `RTO`, `Insurance`, `EW 1 Year` and so on). 0 and ₹1 mean "not available"; so does an empty cell for a new car. Extra columns named `Discount: ...`, `Charge: ...` or `Optional: ...` appear in quotations by that name.
   2. Stock. Tata's DealerStock sheet works unchanged: Allocated comes in as Blocked, In Transit as on the way. Names are matched to the price list.
   3. Staff, with seniors above their teams.
   4. Dealer details, or type them in Settings.
   **The showroom's STOCK SHEET workbook** can be uploaded as it is, as often as wanted. Hidden tabs are left out.
   - The price tab (a block for each model): prices, registration, insurance and warranty are replaced. Schemes, add-ons and discount limits, which the tab does not have, stay as they are. New variants start without schemes and limits. Registration with a scrap certificate is worked out as 75% of RTO, as on every car of the old list.
   - The STOCK tab: a car with a customer, a CA name or a booking remark comes in as Blocked, with **Held for**. Seniors see the name; salespeople see only that it is held. When the name is removed from the sheet, the car is free again. BBND cars are not taken. RAS is shown to seniors in Stock.
   - The DEMO tab: test drive cars, down to the line SOLD.
   - The app asks for the year of the cars, because the price tab does not say it.

   **Update or Replace** is asked at every upload of prices, stock, colours, accessories, coatings or banks.
   - **Update** adds what is new and changes what is in the file. Nothing is removed, and an empty cell keeps the old value. To take an amount away, write 0. An empty customer name in the STOCK tab still means that the car is free.
   - **Replace** also removes what is not in the file. Allotted cars, demo cars, staff, enquiries and dealer details are never removed. If a row has a problem, nothing is removed.

   Several files can be chosen together. Rows with problems are listed; the rest go in. **Missing data** on the same screen lists what still has to be filled in: cars without a price, scheme, limit or colour, jobs with nobody, people without a senior and empty dealer details.

   **Logins for staff.** A person signs in with the Login ID, not with the name.
   - **One person:** in **Staff** press the name, change the Login ID if you like, write a password or press **Make a password**, and save. The app then shows the address, Login ID and password once, to copy and give to that person.
   - **Many people:** download **Login IDs and passwords** in Staff. It has everyone in the app; only the two yellow columns can be filled. Upload it under **Upload lists**. Rows left empty are not changed.
   - **New people:** download **New staff**, an empty sheet with job and senior from dropdowns, and upload it the same way. A Login ID already in use is refused.
   - A password given by someone else works only until the first sign-in. The person must then choose their own before anything else opens. Later they change it by pressing their name.
   - Someone who forgot the password gets a new one from the owner or GM. Nobody can look up a password, and after 10 wrong tries a login waits up to 15 minutes.
   - The **Staff** list shows who has not signed in yet. The whole staff file can also give passwords, but it never replaces one that a person chose.
   **Scheme letters.** Upload Tata's monthly PDF, one for petrol, diesel and CNG and one for electric, on the dashboard or in **Scheme letters**.
   - The app reads the offer tables, the dates and the corporate, SSS and SBI YONO tables. It works on the owner's own device and server; no outside service sees the letter. A scan (a picture) cannot be read.
   - Every line is checked against the **Max offer** printed in the letter. A line that does not add up is not used. The same check finds the cars where only one of exchange, scrap and loyalty is allowed.
   - Each line is matched to the cars of the price list by model, fuel, variant, gearbox, battery, L, DK, Camo, and before or after the facelift (Outgoing, MCE). Punch EV made in 2025, or named 25, 35, MR or LR, is the outgoing car; 30 or 40 kWh is the 2026 car, which has no consumer offer this month. Sierra EV Pure and Pure S are 63 kWh and Empowered A is 75 kWh when the price list leaves the battery out. Tiago EV XE is medium range and XZ+ is long range when the price list leaves MR or LR out. When the price list leaves out a fact that changes the offer, such as MR or LR, 63 or 75 kWh, outgoing or 2026, or manual or automatic, the scheme screen asks. The letter cannot be used until each question is answered. Another line can be chosen for any car; the choice is kept for next month's letter if the line has the same words.
   - **Use this letter** replaces the old schemes. Consumer lines cover cars of the year the letter names (MY26). Electric corporate, solar and SSS offers also cover manufacturing year 2025, as those tables say. Old offers that are not in it, such as RAS support, are taken away unless ticked.
   - Exchange carnival offers disappear from quotations after their last day. A quotation is not valid longer than the offers in it.
   - After its last day a letter goes on, as Tata writes, until the next one is used. The quotation form then shows a warning, and the owner and GM get a job to upload the new one.
   - When a price file is uploaded later, the letter still decides the schemes, and new variants get theirs.
   - The dealer's share of each scheme and the claim rules are not used yet. The PDF is kept and can be downloaded.
4. **Discount limits:** write the most each person may give in **Staff**, in the box beside the name, then press Save. That limit counts on every car. For people without one, `Sales Limit`, `TL Limit` and `Manager Limit` in the price list set the most each post may give on each car (`CA_Cap`, `TL_Cap` and `AddDiscLim` in the old sheet). If the car has none either, every extra discount needs approval. An upload never takes away a limit set in Staff. The Staff screen is in the order GM, sales manager, team leader, salespeople; the other departments come after them.
5. On each phone, open the address in Chrome and choose **Add to Home screen**.

### Rules of a quotation

- Price after discount = ex-showroom, less schemes, additional discount and SSS. TCS is 1% of that when it is above ₹10 lakh.
- Only one of each: exchange or scrap, corporate or SSS offer, loyalty, registration type, warranty, coating. An additional exchange bonus needs its exchange offer. Add-ons need our insurance.
- Additional discount and SSS together are compared with the limit. The scrap certificate (Safari, Harrier) and the corporate offer (EV) lower a limit from the price list, not one from Staff. The app never sends the limits or the dealer margin to a phone.
- TRC is charged only if switched on in Settings.
- The dashboard has **New quotation** for everyone who sells, the owner included. The owner and GM choose who looks after the customer: **Me** (no salesperson is told) or a salesperson. After a trial, mark the enquiry lost with the reason Test.
- **Records:** the owner's and GM's dashboard shows the latest quotations of everyone. **Quotations**, tab **All records**, has every version, also of booked and lost customers.
- **Link for staff:** `https://<address>/#/leads/new/quote` opens a new quotation after sign-in. The owner's dashboard has a button to copy it. Each person signs in with their own Login ID, so every record has a name.
- **Change quotation** makes a new version with the same choices. The colour can wait until booking. A quotation saved with **Not decided yet** is listed under **Quotations**, tab **Incomplete**, until a colour is chosen.
- The quotation lists every model, variant and colour in the price list. Each colour shows how many cars of that model, variant and colour are free in stock.
- **Customer details** fills PAN, address and so on for the quotation, proforma invoice and booking form. The proforma opens only when the discount is approved.

### Who reports to whom

In **Staff**, each sales person is placed under a team leader, sales manager or GM. Posts nobody holds are left out, so a salesperson can report straight to a sales manager. Everywhere a salesperson is chosen, the lists go Sales Manager, Team Leader, Salesperson. **Next in turn** stays inside the team chosen. Discount approvals follow the same line. A senior cannot be switched off or change job until their team is moved.

### Salesperson dashboard

On **Today**, a salesperson sees their own customers. A team leader sees the team. An EV or PV manager, the GM and the owner see that sales side. Each number opens the list behind it.

A four-wheeler sale, as showrooms usually run it, moves only when the step has happened:

| Step | What the salesperson does | Where it is on the dashboard |
|---|---|---|
| New enquiry | Call. Record source, model and who owns the customer | **New enquiry**. **Call first** until the first call is saved |
| Spoken to | Ask use, budget, fuel, when they will buy, loan or own money, and any old car | **Spoken to** |
| Test drive | Book the slot. Start with the licence and kilometres. Finish the drive | **Test drives open**. **Test drive done** after it is finished |
| Quotation | Give the on-road price the same day. Colour can wait | **Quotation given**. **Colour not decided** until a colour is chosen |
| Follow-up | Every open customer has a next date | **Follow up today** |
| Old car and loan | Keep the old car separate from the offer. Loan papers go to finance after booking | **Old car noted**, **Paying by loan** |
| Booking | Papers, then payment proof. The oldest matching car is held | **Booked**, **Booking papers or payment**, **Waiting for a car** |
| Delivered | Handover after every desk has cleared the car | **Delivered** |
| Lost | Write the reason | **Lost** |

**This month** counts enquiries that arrived this month and how many were called, driven, quoted, booked and delivered. **Customers to act on** lists the people whose first call, follow-up, test drive, colour or booking papers are still open.

## 3. How a sale moves

| Step | Who | What happens next, by itself |
|---|---|---|
| New enquiry | Reception or salesperson | Given to the chosen salesperson, or the next in turn |
| Follow-up | Salesperson | Reminder on the date; the team leader hears if it is missed |
| Test drive | Salesperson and coordinator | Salesperson asks. Coordinator marks **Car is ready**. Salesperson is told, starts the drive with licence and kilometres, and finishes it. With no demo car, the customer waits in a list |
| Quotation | Salesperson | Saved under **Quotations** and sent on WhatsApp. Find it later by the customer's mobile |
| Book now | Salesperson | From the saved quotation. Papers are added by camera or file; the GM sets which ones are needed in Settings |
| Approval | Team leader, manager or GM | Only when the extra discount is above the salesperson's limit. It goes to the nearest senior whose limit covers it |
| Payment | Salesperson uploads the booking proof (the cashier can also take money), Accounts confirms it | The first confirmed payment fixes the place in the queue. The oldest matching car is held |
| Loan, inspection, invoice, insurance, registration, fitting | Each desk | Each step opens when the ones before it are finished |
| No dues | Every desk | When all have said yes, the GM can release the car |
| Gate pass and delivery | GM | Feedback call goes to customer relations |

**Cancelling:** the salesperson asks and a manager decides. The car goes at once to the next waiting customer, and Accounts is told what to refund.

**Hidden bookings:** customer relations asks customers directly whether they have booked. If one says yes and there is no booking, the GM, owner and Accounts are told; the sales team is not. Accounts can also enter bank money nobody has claimed, and the app looks for the customer.

## 4. Who sees what

| Person | Sees |
|---|---|
| Owner, GM | Everything |
| EV or PV manager | All EV customers, or all others |
| Team leader | Own team |
| Salesperson | Own customers |
| Other desks | Bookings. PAN is hidden from accessories, inspection and customer relations |

## 5. Rules the app will not let anyone break

- One car is never given to two bookings.
- The person who took a payment cannot verify it, not even the GM.
- A bank reference is accepted only once.
- Cash for one booking stays below the limit in Settings.
- No delivery until every desk has cleared the car.
- Every change is recorded with the person's name and the time.
