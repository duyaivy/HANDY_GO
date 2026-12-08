import { describe, expect, it } from 'vitest';
import {
  normalizeMultiSelectValues,
  parseMultiSelectQuery,
  toPrismaMultiFilter,
} from './multi-select-query.util.js';

describe('multi-select-query.util', () => {
  describe('parseMultiSelectQuery', () => {
    it('returns undefined when input is undefined', () => {
      expect(parseMultiSelectQuery(undefined)).toBeUndefined();
    });

    it('returns empty array for null, empty string, or empty array', () => {
      expect(parseMultiSelectQuery(null)).toEqual([]);
      expect(parseMultiSelectQuery('')).toEqual([]);
      expect(parseMultiSelectQuery([])).toEqual([]);
    });

    it('preserves empty tokens for malformed comma-separated or whitespace inputs', () => {
      expect(parseMultiSelectQuery('   ')).toEqual(['']);
      expect(parseMultiSelectQuery(',')).toEqual(['']);
      expect(parseMultiSelectQuery('a,')).toEqual(['a', '']);
      expect(parseMultiSelectQuery(',a')).toEqual(['', 'a']);
      expect(parseMultiSelectQuery('a,,b')).toEqual(['a', '', 'b']);
      expect(parseMultiSelectQuery(['a', ''])).toEqual(['a', '']);
    });

    it('parses single, comma-separated, array, and mixed inputs with deduplication', () => {
      expect(parseMultiSelectQuery('a')).toEqual(['a']);
      expect(parseMultiSelectQuery('a,b')).toEqual(['a', 'b']);
      expect(parseMultiSelectQuery('a, b')).toEqual(['a', 'b']);
      expect(parseMultiSelectQuery('a,a')).toEqual(['a']);
      expect(parseMultiSelectQuery(['a', 'b'])).toEqual(['a', 'b']);
      expect(parseMultiSelectQuery(['a,b', 'c'])).toEqual(['a', 'b', 'c']);
      expect(parseMultiSelectQuery(['a, b', 'b'])).toEqual(['a', 'b']);
    });

    it('preserves non-string items so class-validator rejects them', () => {
      expect(parseMultiSelectQuery(123)).toEqual([123]);
      expect(parseMultiSelectQuery(['a', 123])).toEqual(['a', 123]);
    });
  });

  describe('normalizeMultiSelectValues', () => {
    it('returns empty array for undefined, null, or blank strings', () => {
      expect(normalizeMultiSelectValues(undefined)).toEqual([]);
      expect(normalizeMultiSelectValues(null)).toEqual([]);
      expect(normalizeMultiSelectValues('')).toEqual([]);
    });

    it('normalizes single, comma-separated, and array values with deduplication', () => {
      expect(normalizeMultiSelectValues('a')).toEqual(['a']);
      expect(normalizeMultiSelectValues('a,b')).toEqual(['a', 'b']);
      expect(normalizeMultiSelectValues(['a', 'b'])).toEqual(['a', 'b']);
      expect(normalizeMultiSelectValues(['a, b', 'b', 'c'])).toEqual([
        'a',
        'b',
        'c',
      ]);
    });
  });

  describe('toPrismaMultiFilter', () => {
    it('returns undefined for empty list, scalar for single, and { in } for multiple', () => {
      expect(toPrismaMultiFilter([])).toBeUndefined();
      expect(toPrismaMultiFilter(['a'])).toBe('a');
      expect(toPrismaMultiFilter(['a', 'b'])).toEqual({ in: ['a', 'b'] });
    });
  });
});
