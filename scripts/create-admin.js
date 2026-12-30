// Creates the first admin, since signup needs an existing admin login.
//   ADMIN_PASSWORD='...' npm run create-admin -- <userId> "<username>"
import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';

const [userId, username] = process.argv.slice(2);
const password = process.env.ADMIN_PASSWORD;
if (!userId || !username || !password) {
  console.error('Usage: ADMIN_PASSWORD=... npm run create-admin -- <userId> "<username>"');
  process.exit(1);
}

await connectDB();
try {
  if (await User.exists({ userId })) throw new Error(`User ${userId} already exists`);
  await User.create({ userId, username, password, role: 'admin' });
  console.log(`Admin ${userId} created`);
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
