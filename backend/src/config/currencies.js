// Currencies the API accepts (ISO 4217 codes). The database only checks the
// three-capital-letters format; this list keeps users from inventing codes like "ABC".
const SUPPORTED_CURRENCIES = Object.freeze([
  'UZS', 'USD', 'EUR', 'RUB', 'GBP', 'KZT', 'KGS', 'TJS', 'TRY', 'CNY', 'KRW', 'JPY', 'AED',
]);

module.exports = { SUPPORTED_CURRENCIES };
