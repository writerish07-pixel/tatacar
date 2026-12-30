import crypto from 'crypto';

// e.g. BKG-261230-9F3A1C7B
const documentId = (prefix) => {
  const day = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `${prefix}-${day}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
};

export default documentId;
