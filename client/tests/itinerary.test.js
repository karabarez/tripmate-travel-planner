import test from 'node:test';
import assert from 'node:assert/strict';
import { itineraryText } from '../src/lib/itinerary.js';

test('copy preserves planned order and calendar dates across month boundaries', () => {
  const text = itineraryText('2026-01-31', [
    { day_index: 1, status: 'planned', name: 'Fort' },
    { day_index: 0, status: 'planned', name: 'Market', start_time: '09:00:00' },
    { day_index: 0, status: 'dropped', name: 'Museum' },
    { day_index: 0, status: 'planned', name: 'Palace', start_time: '11:00' },
  ]);
  assert.equal(text, 'Day 1 (Sat 31 Jan)\n09:00 Market\n11:00 Palace\n\nDay 2 (Sun 1 Feb)\nTime TBD Fort');
});
