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
3. **Upload lists**, in this order. Each has a sample file.
   1. Price list. Name columns `Discount: ...`, `Charge: ...` or `Optional: ...` and they appear in quotations by that name. Road tax and insurance are amounts you enter; the app does not guess them. Write every colour of the variant in `Colours`, like `White / Grey / Blue`. This list fills the dropdowns: model, fuel, variant, year, colour, price.
   2. Stock. Mark demo cars `Demo`.
   3. Accessories.
   4. Staff, with team leaders above their teams.
4. **Staff:** set each person's extra discount limit. It starts at 0, so every extra discount goes for approval until you change it.
5. On each phone, open the address in Chrome and choose **Add to Home screen**.

### Who reports to whom

In **Staff**, each sales person is placed under a team leader, sales manager or GM. Posts nobody holds are left out, so a salesperson can report straight to a sales manager. Everywhere a salesperson is chosen, the lists go Sales Manager, Team Leader, Salesperson. **Next in turn** stays inside the team chosen. Discount approvals follow the same line. A senior cannot be switched off or change job until their team is moved.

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
