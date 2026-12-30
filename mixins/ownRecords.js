// Query filter limiting sales staff to records they own; other roles see everything.
// `fields` are the user-reference fields that count as ownership.
const ownRecords = (user, ...fields) =>
  user.role === 'sales' ? { $or: fields.map((field) => ({ [field]: user.userId })) } : {};

export default ownRecords;
