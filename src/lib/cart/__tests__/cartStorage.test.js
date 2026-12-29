import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CART_STORAGE_KEY, cartItemId, parseCartIds, readCartIds, writeCartIds } from '../cartStorage';
import { MAX_CART_ITEMS } from '../constants';

beforeEach(() => window.localStorage.clear());

describe('cartStorage', () => {
  it('round-trips IDs under a versioned key', () => {
    writeCartIds(['a', 'bundle:b']);
    expect(CART_STORAGE_KEY).toMatch(/\.v\d+$/);
    expect(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual(['a', 'bundle:b']);
    expect(readCartIds()).toEqual(['a', 'bundle:b']);
  });

  it.each([
    ['nothing stored', null],
    ['invalid JSON', '{oops'],
    ['a non-array', '{"ids":["a"]}'],
    ['null', 'null'],
  ])('reads %s as an empty cart', (_name, raw) => {
    expect(parseCartIds(raw)).toEqual([]);
  });

  it('drops non-string, empty and duplicate IDs and caps the cart size', () => {
    expect(parseCartIds('["a", 1, null, "", "a", {"_id":"x"}, "b"]')).toEqual(['a', 'b']);
    const many = Array.from({ length: MAX_CART_ITEMS + 5 }, (_, i) => `id-${i}`);
    expect(parseCartIds(JSON.stringify(many))).toHaveLength(MAX_CART_ITEMS);
  });

  it('does not rewrite the same set of IDs in another order', () => {
    writeCartIds(['a', 'b']);
    writeCartIds(['b', 'a']);
    expect(readCartIds()).toEqual(['a', 'b']);
  });

  it('survives blocked storage', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(readCartIds()).toEqual([]);
    expect(() => writeCartIds(['a'])).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });

  it('identifies items by _id, then id', () => {
    expect(cartItemId({ _id: 'x', id: 'y' })).toBe('x');
    expect(cartItemId({ id: 'y' })).toBe('y');
    expect(cartItemId(null)).toBe('');
  });
});
