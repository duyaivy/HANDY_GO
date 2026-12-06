import { Injectable } from '@nestjs/common';
import {
  MAX_RATING_STAR,
  ModerationReasonType,
  NEGATIVE_MAX_RATING,
  POSITIVE_MIN_RATING,
} from '../reviews.constants.js';
import {
  GENERIC_SEEDING_PHRASES,
  INTENSIFIER_WEIGHTS,
  type LexiconEntry,
  NEGATION_DAMPEN_FACTOR,
  NEGATION_WINDOW_TOKENS,
  NEGATION_WORDS,
  NEGATIVE_LEXICON,
  NEGATIVE_SCORE_THRESHOLD,
  POSITIVE_LEXICON,
  POSITIVE_SCORE_THRESHOLD,
  SEEDING_MAX_COMMENT_LENGTH,
  SentimentPolarity,
  SuspiciousFlag,
  TEENCODE_MAP,
} from './review-lexicon.constants.js';

export interface ReviewAnalysisResult {
  textSentiment: SentimentPolarity;
  starSentiment: SentimentPolarity;
  score: number;
  confidence: number;
  matchedPositiveTerms: string[];
  matchedNegativeTerms: string[];
  negatedTerms: string[];
  suspiciousFlags: SuspiciousFlag[];
  isSuspicious: boolean;
  suggestedReasonType: ModerationReasonType | null;
}

const CONTACT_OR_LINK_REGEX =
  /https?:\/\/|www\.|(?:\b0[35789]\d{8}\b)|(?:\bzalo\b)/i;
const REPEATED_CHAR_REGEX = /(.)\1{4,}/i;
const CLAUSE_SPLIT_REGEX = /[.,!?;:\n\r]+/;
const PUNCTUATION_REGEX = /[^\p{L}\p{N}\s]/gu;

@Injectable()
export class ReviewSentimentAnalyzerService {
  private readonly lexiconMap: Map<string, LexiconEntry>;
  private readonly maxPhraseTokens: number;
  private readonly negationSet: Set<string>;
  private readonly genericSeedingSet: Set<string>;

  constructor() {
    this.lexiconMap = new Map<string, LexiconEntry>();
    let maxTokens = 1;

    for (const entry of [...POSITIVE_LEXICON, ...NEGATIVE_LEXICON]) {
      const normalized = entry.phrase.trim().toLowerCase();
      this.lexiconMap.set(normalized, entry);
      const tokenLen = normalized.split(/\s+/).length;
      if (tokenLen > maxTokens) {
        maxTokens = tokenLen;
      }
    }

    this.maxPhraseTokens = maxTokens;
    this.negationSet = new Set(NEGATION_WORDS);
    this.genericSeedingSet = new Set(GENERIC_SEEDING_PHRASES);
  }

  /**
   * Phân tích cảm xúc câu chữ (rule-based) và phát hiện dấu hiệu đánh giá sai sự thật / seeding / spam.
   */
  analyzeReview(input: {
    rating: number;
    comment?: string | null;
  }): ReviewAnalysisResult {
    const rawComment = (input.comment ?? '').trim();
    const starSentiment = this.resolveStarSentiment(input.rating);

    if (!rawComment) {
      return {
        textSentiment: SentimentPolarity.NEUTRAL,
        starSentiment,
        score: 0,
        confidence: 0,
        matchedPositiveTerms: [],
        matchedNegativeTerms: [],
        negatedTerms: [],
        suspiciousFlags: [],
        isSuspicious: false,
        suggestedReasonType: null,
      };
    }

    const clauses = rawComment
      .split(CLAUSE_SPLIT_REGEX)
      .map((clause) => this.tokenize(clause))
      .filter((clauseTokens) => clauseTokens.length > 0);
    const normalizedText = clauses.flat().join(' ');
    const matchedPositiveTerms: string[] = [];
    const matchedNegativeTerms: string[] = [];
    const negatedTerms: string[] = [];

    let totalScore = 0;
    let matchCount = 0;

    for (const tokens of clauses) {
      let index = 0;

      while (index < tokens.length) {
        const match = this.findLongestMatch(tokens, index);
        if (!match) {
          index += 1;
          continue;
        }

        const { entry, tokenLength } = match;
        const isNegated = this.hasNegationBefore(tokens, index);
        const intensifier = this.findIntensifierBefore(tokens, index);

        let weight = entry.weight * intensifier;
        if (isNegated) {
          weight =
            entry.weight > 0
              ? -weight
              : Math.abs(weight) * NEGATION_DAMPEN_FACTOR;
          negatedTerms.push(entry.phrase);
        }

        totalScore += weight;
        matchCount += 1;

        if (weight > 0) {
          matchedPositiveTerms.push(
            isNegated ? `không ${entry.phrase}` : entry.phrase,
          );
        } else if (weight < 0) {
          matchedNegativeTerms.push(
            isNegated ? `không ${entry.phrase}` : entry.phrase,
          );
        }

        index += tokenLength;
      }
    }

    const roundedScore = Number(totalScore.toFixed(2));
    const textSentiment = this.resolveScoreSentiment(roundedScore);
    const confidence = this.calculateConfidence(roundedScore, matchCount);

    const suspiciousFlags = this.detectSuspiciousFlags({
      rawComment,
      normalizedText,
      rating: input.rating,
      textSentiment,
    });

    const suggestedReasonType = this.suggestModerationReason(
      input.rating,
      textSentiment,
      suspiciousFlags,
    );

    return {
      textSentiment,
      starSentiment,
      score: roundedScore,
      confidence,
      matchedPositiveTerms,
      matchedNegativeTerms,
      negatedTerms,
      suspiciousFlags,
      isSuspicious: suspiciousFlags.length > 0,
      suggestedReasonType,
    };
  }

  private tokenize(raw: string): string[] {
    const cleaned = raw
      .toLowerCase()
      .replace(PUNCTUATION_REGEX, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) {
      return [];
    }

    return cleaned
      .split(' ')
      .map((token) => TEENCODE_MAP[token] ?? token)
      .filter((token) => token.length > 0);
  }

  private findLongestMatch(
    tokens: string[],
    startIndex: number,
  ): { entry: LexiconEntry; tokenLength: number } | null {
    const maxLen = Math.min(this.maxPhraseTokens, tokens.length - startIndex);

    for (let len = maxLen; len >= 1; len -= 1) {
      const candidate = tokens.slice(startIndex, startIndex + len).join(' ');
      const entry = this.lexiconMap.get(candidate);
      if (entry) {
        return { entry, tokenLength: len };
      }
    }

    return null;
  }

  private hasNegationBefore(tokens: string[], matchIndex: number): boolean {
    const windowStart = Math.max(0, matchIndex - NEGATION_WINDOW_TOKENS);
    for (let i = windowStart; i < matchIndex; i += 1) {
      if (this.negationSet.has(tokens[i])) {
        return true;
      }
      if (i + 1 < matchIndex) {
        const bigram = `${tokens[i]} ${tokens[i + 1]}`;
        if (this.negationSet.has(bigram)) {
          return true;
        }
      }
    }
    return false;
  }

  private findIntensifierBefore(tokens: string[], matchIndex: number): number {
    if (matchIndex <= 0) {
      return 1;
    }

    if (matchIndex >= 2) {
      const bigram = `${tokens[matchIndex - 2]} ${tokens[matchIndex - 1]}`;
      if (INTENSIFIER_WEIGHTS[bigram] !== undefined) {
        return INTENSIFIER_WEIGHTS[bigram];
      }
    }

    const prevToken = tokens[matchIndex - 1];
    return INTENSIFIER_WEIGHTS[prevToken] ?? 1;
  }

  private resolveScoreSentiment(score: number): SentimentPolarity {
    if (score >= POSITIVE_SCORE_THRESHOLD) {
      return SentimentPolarity.POSITIVE;
    }
    if (score <= NEGATIVE_SCORE_THRESHOLD) {
      return SentimentPolarity.NEGATIVE;
    }
    return SentimentPolarity.NEUTRAL;
  }

  private resolveStarSentiment(rating: number): SentimentPolarity {
    if (rating <= NEGATIVE_MAX_RATING) {
      return SentimentPolarity.NEGATIVE;
    }
    if (rating >= POSITIVE_MIN_RATING) {
      return SentimentPolarity.POSITIVE;
    }
    return SentimentPolarity.NEUTRAL;
  }

  private calculateConfidence(score: number, matchCount: number): number {
    if (matchCount === 0) {
      return 0;
    }
    const raw = Math.min(1, (Math.abs(score) / 6) * 0.7 + Math.min(matchCount, 3) * 0.1);
    return Number(raw.toFixed(2));
  }

  private detectSuspiciousFlags(params: {
    rawComment: string;
    normalizedText: string;
    rating: number;
    textSentiment: SentimentPolarity;
  }): SuspiciousFlag[] {
    const flags: SuspiciousFlag[] = [];

    if (CONTACT_OR_LINK_REGEX.test(params.rawComment)) {
      flags.push(SuspiciousFlag.CONTAINS_CONTACT_OR_LINK);
    }

    if (REPEATED_CHAR_REGEX.test(params.rawComment)) {
      flags.push(SuspiciousFlag.GIBBERISH_OR_SPAM);
    }

    const isFalsePositiveMismatch =
      params.rating >= POSITIVE_MIN_RATING &&
      params.textSentiment === SentimentPolarity.NEGATIVE;
    const isFalseNegativeMismatch =
      params.rating <= NEGATIVE_MAX_RATING &&
      params.textSentiment === SentimentPolarity.POSITIVE;

    if (isFalsePositiveMismatch || isFalseNegativeMismatch) {
      flags.push(SuspiciousFlag.RATING_TEXT_MISMATCH);
    }

    if (
      params.rating === MAX_RATING_STAR &&
      params.normalizedText.length > 0 &&
      params.normalizedText.length <= SEEDING_MAX_COMMENT_LENGTH &&
      this.genericSeedingSet.has(params.normalizedText)
    ) {
      flags.push(SuspiciousFlag.POSSIBLE_SEEDING);
    }

    return flags;
  }

  private suggestModerationReason(
    rating: number,
    textSentiment: SentimentPolarity,
    flags: SuspiciousFlag[],
  ): ModerationReasonType | null {
    if (flags.length === 0) {
      return null;
    }

    if (
      flags.includes(SuspiciousFlag.CONTAINS_CONTACT_OR_LINK) ||
      flags.includes(SuspiciousFlag.GIBBERISH_OR_SPAM)
    ) {
      return ModerationReasonType.SPAM_SEEDING;
    }

    if (
      rating >= POSITIVE_MIN_RATING &&
      (textSentiment === SentimentPolarity.NEGATIVE ||
        flags.includes(SuspiciousFlag.POSSIBLE_SEEDING))
    ) {
      return ModerationReasonType.FALSE_POSITIVE;
    }

    if (
      rating <= NEGATIVE_MAX_RATING &&
      textSentiment === SentimentPolarity.POSITIVE
    ) {
      return ModerationReasonType.FALSE_NEGATIVE;
    }

    return ModerationReasonType.OTHER;
  }
}

