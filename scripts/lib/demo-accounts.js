/**
 * DEMO-ONLY accounts for local development and the Postman demo (plain data, no imports, so it can be
 * loaded before the app config). Never use these on a real deployment:
 * `npm run db:seed` refuses --demo when NODE_ENV=production.
 */
export const DEMO_ACCOUNTS = {
  admin: { name: 'Demo Admin', email: 'admin@demo.test', password: 'Admin@12345', role: 'admin' },
  teacher: { name: 'Priya Sharma', email: 'teacher@demo.test', password: 'Teacher@12345', role: 'teacher' },
  students: [
    { name: 'Arjun Mehta', email: 'arjun@demo.test', password: 'Student@12345', role: 'student', roll_number: '1RV23CS001' },
    { name: 'Diya Nair', email: 'diya@demo.test', password: 'Student@12345', role: 'student', roll_number: '1RV23CS002' },
    { name: 'Kabir Rao', email: 'kabir@demo.test', password: 'Student@12345', role: 'student', roll_number: '1RV23CS003' },
  ],
};
