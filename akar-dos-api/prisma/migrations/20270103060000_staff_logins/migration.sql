-- A password given by someone else must be changed at the first sign-in, and the Staff screen shows who has signed in.
ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "last_login_at" TIMESTAMP(3);

UPDATE "users" u SET "last_login_at" = s."last"
FROM (SELECT "user_id", MAX("created_at") AS "last" FROM "user_sessions" GROUP BY "user_id") s
WHERE s."user_id" = u."id";

-- Logins that were only prepared. The owner chose the password of the first login.
UPDATE "users" SET "must_change_password" = true WHERE "last_login_at" IS NULL AND "role" <> 'OWNER';
