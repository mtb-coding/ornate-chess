// Country list and the drawn flags. Run: node tests/countries.test.mjs
import assert from 'node:assert/strict';
import { BIO_MAX, COUNTRIES, countryName, flagHtml, isCountry } from '../src/countries.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log(`ok   ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL ${name}\n  ${err.stack || err.message}`); }
}

test('every country has a two-letter code and a drawn flag', () => {
  assert.equal(BIO_MAX, 160);
  assert.ok(COUNTRIES.length >= 40);
  const codes = new Set();
  const names = COUNTRIES.map((country) => country.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
  for (const country of COUNTRIES) {
    assert.match(country.code, /^[a-z]{2}$/);
    assert.equal(codes.has(country.code), false);
    codes.add(country.code);
    assert.equal(isCountry(country.code), true);
    assert.equal(countryName(country.code), country.name);
    const html = flagHtml(country.code);
    assert.match(html, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 60 40"/);
    assert.equal(html.includes('id='), false);
    assert.equal(html.includes('<svg'), true);
  }
  assert.equal(isCountry(''), false);
  assert.equal(isCountry('FR'), false);
  assert.equal(flagHtml(''), '');
  assert.equal(flagHtml('zz'), '');
  assert.equal(countryName('zz'), '');
});

console.log(failed ? `\n${failed} failed` : '\nCountry checks passed');
process.exit(failed ? 1 : 0);
