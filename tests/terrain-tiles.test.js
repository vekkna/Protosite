const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');

test('a game always turns up 5 to 7 terrain features, whatever the army size', () => {
    assert.equal(E.TERRAIN_TILES.length, 16);
    for (const n of [12, 16]) {
        const seen = new Set();
        for (let i = 0; i < 2000; i++) {
            const deck = E.shuffledTerrainDeck(Math.random, n);
            assert.equal(deck.length, n);
            seen.add(deck.filter(t => t !== 'x').length);
        }
        assert.deepEqual([...seen].sort(), [5, 6, 7]);
    }
});
