import test from 'node:test';
import assert from 'node:assert/strict';
import { getStorageImageKey, resolveMenuImage } from '../src/utils/menuImageDelivery.js';

const source = 'https://firebasestorage.googleapis.com/v0/b/menu-bucket/o/products%2Fcoffee.png?alt=media&token=example';
const variants = { 'menu-bucket/products/coffee.png': 'assets/menu-optimized/abcdef1234.webp' };
const options = { mode: 'optimized', variants, baseUrl: '/menu/' };

test('uses the same optimized asset after rotating a Storage download token', () => {
  const expected = '/menu/assets/menu-optimized/abcdef1234.webp';
  assert.equal(resolveMenuImage(source, options), expected);
  assert.equal(resolveMenuImage(source.replace('token=example', 'token=rotated'), options), expected);
  assert.equal(resolveMenuImage(source, { ...options, baseUrl: '/MENU-DIGITAL/' }), '/MENU-DIGITAL/assets/menu-optimized/abcdef1234.webp');
});

test('rollback returns the exact original URL without modifying product data', () => {
  assert.equal(resolveMenuImage(source, { ...options, mode: 'original' }), source);
});

test('new images, unsupported hosts, and malformed URLs keep their original source', () => {
  for (const value of [source.replace('coffee.png', 'new.png'), source.replace('googleapis.com', 'example.com'), '/assets/logo.png', '', null]) {
    assert.equal(resolveMenuImage(value, options), value);
  }
  assert.equal(getStorageImageKey(source.replace('coffee.png', '%broken')), '');
});

test('does not decode an object path twice or accept an unsafe manifest path', () => {
  assert.equal(getStorageImageKey(source.replace('coffee.png', 'coffee%252F.png')), 'menu-bucket/products/coffee%2F.png');
  assert.equal(resolveMenuImage(source, { ...options, variants: { 'menu-bucket/products/coffee.png': '../private.webp' } }), source);
});
