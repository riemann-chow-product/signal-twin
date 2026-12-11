'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { renderPNG } = require('../scripts/generate-fallback-follow-image');

test('fallback follow image renders a valid PNG', () => {
  const png = renderPNG(32, 16);

  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 32);
  assert.equal(png.readUInt32BE(20), 16);
  assert.equal(png.readUInt32BE(png.length - 12), 0);
  assert.equal(png.toString('ascii', png.length - 8, png.length - 4), 'IEND');
});
