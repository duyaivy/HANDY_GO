import { describe, expect, it } from 'vitest';
import { ModerationReasonType } from '../reviews.constants.js';
import {
  SentimentPolarity,
  SuspiciousFlag,
} from './review-lexicon.constants.js';
import { ReviewSentimentAnalyzerService } from './review-sentiment-analyzer.service.js';

describe('ReviewSentimentAnalyzerService', () => {
  const analyzer = new ReviewSentimentAnalyzerService();

  it('detects strong positive Vietnamese service review', () => {
    const res = analyzer.analyzeReview({
      rating: 5,
      comment: 'Thợ đến đúng giờ, làm việc rất cẩn thận, nhiệt tình và giá hợp lý!',
    });

    expect(res.textSentiment).toBe(SentimentPolarity.POSITIVE);
    expect(res.starSentiment).toBe(SentimentPolarity.POSITIVE);
    expect(res.score).toBeGreaterThan(5);
    expect(res.isSuspicious).toBe(false);
    expect(res.matchedPositiveTerms).toEqual(
      expect.arrayContaining(['đúng giờ', 'cẩn thận', 'nhiệt tình', 'hợp lý']),
    );
  });

  it('handles Vietnamese negation before positive words (e.g. "không nhiệt tình", "chưa đúng giờ")', () => {
    const res = analyzer.analyzeReview({
      rating: 2,
      comment: 'Thợ không nhiệt tình, làm ko cẩn thận và chưa đúng giờ.',
    });

    expect(res.textSentiment).toBe(SentimentPolarity.NEGATIVE);
    expect(res.score).toBeLessThan(0);
    expect(res.negatedTerms).toEqual(
      expect.arrayContaining(['nhiệt tình', 'cẩn thận', 'đúng giờ']),
    );
    expect(res.matchedNegativeTerms).toEqual(
      expect.arrayContaining([
        'không nhiệt tình',
        'không cẩn thận',
        'không đúng giờ',
      ]),
    );
    expect(res.isSuspicious).toBe(false);
  });

  it('flags 5-star review with negative wording as false positive mismatch', () => {
    const res = analyzer.analyzeReview({
      rating: 5,
      comment: 'Làm quá ẩu, trễ giờ còn đòi thêm tiền nữa, rất thất vọng.',
    });

    expect(res.textSentiment).toBe(SentimentPolarity.NEGATIVE);
    expect(res.starSentiment).toBe(SentimentPolarity.POSITIVE);
    expect(res.isSuspicious).toBe(true);
    expect(res.suspiciousFlags).toContain(SuspiciousFlag.RATING_TEXT_MISMATCH);
    expect(res.suggestedReasonType).toBe(ModerationReasonType.FALSE_POSITIVE);
  });

  it('flags 1-star review with positive wording as false negative mismatch', () => {
    const res = analyzer.analyzeReview({
      rating: 1,
      comment: 'Thợ sửa triệt để, rất tận tâm và chuyên nghiệp, cảm ơn nhiều.',
    });

    expect(res.textSentiment).toBe(SentimentPolarity.POSITIVE);
    expect(res.starSentiment).toBe(SentimentPolarity.NEGATIVE);
    expect(res.isSuspicious).toBe(true);
    expect(res.suspiciousFlags).toContain(SuspiciousFlag.RATING_TEXT_MISMATCH);
    expect(res.suggestedReasonType).toBe(ModerationReasonType.FALSE_NEGATIVE);
  });

  it('flags short generic 5-star comment as possible seeding', () => {
    const res = analyzer.analyzeReview({
      rating: 5,
      comment: 'okela',
    });

    expect(res.isSuspicious).toBe(true);
    expect(res.suspiciousFlags).toContain(SuspiciousFlag.POSSIBLE_SEEDING);
    expect(res.suggestedReasonType).toBe(ModerationReasonType.FALSE_POSITIVE);
  });

  it('flags spam containing phone/zalo/url or repeated characters', () => {
    const res = analyzer.analyzeReview({
      rating: 5,
      comment: 'Tốt lắm liên hệ zalo 0912345678 hoặc https://spam.example.com okkkkkk',
    });

    expect(res.isSuspicious).toBe(true);
    expect(res.suspiciousFlags).toEqual(
      expect.arrayContaining([
        SuspiciousFlag.CONTAINS_CONTACT_OR_LINK,
        SuspiciousFlag.GIBBERISH_OR_SPAM,
      ]),
    );
    expect(res.suggestedReasonType).toBe(ModerationReasonType.SPAM_SEEDING);
  });

  it('returns neutral zero-confidence result for empty comment', () => {
    const res = analyzer.analyzeReview({ rating: 4, comment: '   ' });
    expect(res.textSentiment).toBe(SentimentPolarity.NEUTRAL);
    expect(res.score).toBe(0);
    expect(res.confidence).toBe(0);
    expect(res.isSuspicious).toBe(false);
  });

  it('does not leak negation across sentence or clause boundaries (P3-02)', () => {
    const sentenceCase = analyzer.analyzeReview({
      rating: 5,
      comment: 'Không ẩu. Tốt.',
    });
    expect(sentenceCase.negatedTerms).toEqual(['ẩu']);
    expect(sentenceCase.matchedPositiveTerms).toEqual(['không ẩu', 'tốt']);
    expect(sentenceCase.matchedNegativeTerms).toEqual([]);
    expect(sentenceCase.textSentiment).toBe(SentimentPolarity.POSITIVE);
    expect(sentenceCase.score).toBe(3.5);

    const commaCase = analyzer.analyzeReview({
      rating: 3,
      comment: 'Không tốt, nhưng nhanh.',
    });
    expect(commaCase.negatedTerms).toEqual(['tốt']);
    expect(commaCase.matchedNegativeTerms).toEqual(['không tốt']);
    expect(commaCase.matchedPositiveTerms).toEqual(['nhanh']);
  });
});

