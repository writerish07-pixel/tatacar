# tatacar
digital showroom

## Run

Needs Node 22.12+ and MongoDB. Copy `.env.example` to `.env` and set `MONGO_URI`.

    npm ci
    ADMIN_PASSWORD='...' npm run create-admin -- <userId> "<username>"   # first admin only
    npm start

There is no public signup: an admin creates staff accounts with `POST /auth/signup`.

## Test

Use a throwaway database whose name contains `test`. It is dropped on every run.

    TEST_MONGO_URI=mongodb://127.0.0.1:27017/tatacar_test npm test
