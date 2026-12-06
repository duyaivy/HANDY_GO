export interface LexiconEntry {
  readonly phrase: string;
  readonly weight: number;
  readonly category:
    | 'quality'
    | 'attitude'
    | 'speed'
    | 'price'
    | 'trust'
    | 'general';
}

export const SentimentPolarity = {
  POSITIVE: 'positive',
  NEUTRAL: 'neutral',
  NEGATIVE: 'negative',
} as const;

export type SentimentPolarity =
  (typeof SentimentPolarity)[keyof typeof SentimentPolarity];

export const SuspiciousFlag = {
  RATING_TEXT_MISMATCH: 'rating_text_mismatch',
  POSSIBLE_SEEDING: 'possible_seeding',
  CONTAINS_CONTACT_OR_LINK: 'contains_contact_or_link',
  GIBBERISH_OR_SPAM: 'gibberish_or_spam',
} as const;

export type SuspiciousFlag =
  (typeof SuspiciousFlag)[keyof typeof SuspiciousFlag];

/**
 * Chuẩn hóa teencode / viết tắt tiếng Việt thường gặp trong đánh giá dịch vụ.
 */
export const TEENCODE_MAP: Record<string, string> = {
  ko: 'không',
  k: 'không',
  kh: 'không',
  khg: 'không',
  kg: 'không',
  hok: 'không',
  hem: 'không',
  hong: 'không',
  đc: 'được',
  dc: 'được',
  dk: 'được',
  okela: 'ok',
  oke: 'ok',
  oki: 'ok',
  okie: 'ok',
  good: 'tốt',
  gud: 'tốt',
  tks: 'cảm ơn',
  thanks: 'cảm ơn',
  thank: 'cảm ơn',
  cx: 'cũng',
  vs: 'với',
  j: 'gì',
  r: 'rồi',
  wa: 'quá',
  qá: 'quá',
  qa: 'quá',
  ntn: 'như thế nào',
  nv: 'nhân viên',
  dv: 'dịch vụ',
  sp: 'sản phẩm',
  sd: 'sử dụng',
  mn: 'mọi người',
  ak: 'à',
  nha: 'nhé',
  lun: 'luôn',
  lm: 'làm',
  bt: 'bình thường',
  bth: 'bình thường',
  rat: 'rất',
  tot: 'tốt',
  te: 'tệ',
  au: 'ẩu',
  nhiet: 'nhiệt',
  tinh: 'tình',
  cham: 'chậm',
  tre: 'trễ',
  dat: 'đắt',
  lua: 'lừa',
};

/**
 * Từ phủ định làm đảo chiều cực tính của cụm từ theo sau trong cửa sổ 1-2 từ.
 */
export const NEGATION_WORDS: readonly string[] = [
  'không',
  'chẳng',
  'chả',
  'chưa',
  'đừng',
  'chớ',
  'đâu có',
  'nào có',
  'thiếu',
  'mất',
  'kém',
  'hết',
  'ngừng',
];

/**
 * Từ tăng/giảm mức độ (intensifiers) đứng trước từ khóa cảm xúc.
 */
export const INTENSIFIER_WEIGHTS: Record<string, number> = {
  'cực kỳ': 1.6,
  'cực kì': 1.6,
  'vô cùng': 1.6,
  'hoàn toàn': 1.5,
  'tuyệt đối': 1.5,
  'hết sức': 1.5,
  'siêu': 1.5,
  'rất': 1.4,
  'quá': 1.4,
  'quá trời': 1.5,
  'cực': 1.4,
  'thực sự': 1.3,
  'thật sự': 1.3,
  'khá': 1.15,
  'hơi': 0.7,
  'chút': 0.7,
  'tí': 0.7,
};

/**
 * Bộ từ vựng tích cực chuyên biệt cho dịch vụ tại nhà HandyGo
 * (sửa chữa điện nước, vệ sinh, lắp đặt, thái độ thợ, tốc độ, giá cả).
 */
export const POSITIVE_LEXICON: readonly LexiconEntry[] = [
  // Strong (+3)
  { phrase: 'tuyệt vời', weight: 3, category: 'general' },
  { phrase: 'xuất sắc', weight: 3, category: 'quality' },
  { phrase: 'hoàn hảo', weight: 3, category: 'quality' },
  { phrase: 'rất hài lòng', weight: 3, category: 'general' },
  { phrase: 'quá hài lòng', weight: 3, category: 'general' },
  { phrase: '10 điểm', weight: 3, category: 'general' },
  { phrase: 'mười điểm', weight: 3, category: 'general' },
  { phrase: 'quá ưng', weight: 3, category: 'general' },
  { phrase: 'rất ưng', weight: 3, category: 'general' },
  { phrase: 'chuyên nghiệp', weight: 3, category: 'attitude' },
  { phrase: 'tận tâm', weight: 3, category: 'attitude' },
  { phrase: 'tận tình', weight: 3, category: 'attitude' },
  { phrase: 'chu đáo', weight: 3, category: 'attitude' },
  { phrase: 'uy tín', weight: 3, category: 'trust' },
  { phrase: 'đáng tin cậy', weight: 3, category: 'trust' },
  { phrase: 'sẽ ủng hộ', weight: 3, category: 'general' },
  { phrase: 'giới thiệu bạn bè', weight: 3, category: 'general' },
  { phrase: 'sửa triệt để', weight: 3, category: 'quality' },
  { phrase: 'bắt bệnh chuẩn', weight: 3, category: 'quality' },

  // Medium (+2)
  { phrase: 'hài lòng', weight: 2, category: 'general' },
  { phrase: 'nhiệt tình', weight: 2, category: 'attitude' },
  { phrase: 'cẩn thận', weight: 2, category: 'quality' },
  { phrase: 'đúng giờ', weight: 2, category: 'speed' },
  { phrase: 'nhanh nhẹn', weight: 2, category: 'speed' },
  { phrase: 'nhanh chóng', weight: 2, category: 'speed' },
  { phrase: 'sạch sẽ', weight: 2, category: 'quality' },
  { phrase: 'gọn gàng', weight: 2, category: 'quality' },
  { phrase: 'tỉ mỉ', weight: 2, category: 'quality' },
  { phrase: 'khéo tay', weight: 2, category: 'quality' },
  { phrase: 'thân thiện', weight: 2, category: 'attitude' },
  { phrase: 'lịch sự', weight: 2, category: 'attitude' },
  { phrase: 'vui vẻ', weight: 2, category: 'attitude' },
  { phrase: 'tử tế', weight: 2, category: 'attitude' },
  { phrase: 'minh bạch', weight: 2, category: 'price' },
  { phrase: 'rõ ràng', weight: 2, category: 'price' },
  { phrase: 'hợp lý', weight: 2, category: 'price' },
  { phrase: 'phải chăng', weight: 2, category: 'price' },
  { phrase: 'đáng tiền', weight: 2, category: 'price' },
  { phrase: 'giá tốt', weight: 2, category: 'price' },
  { phrase: 'chất lượng', weight: 2, category: 'quality' },
  { phrase: 'làm kỹ', weight: 2, category: 'quality' },
  { phrase: 'có tâm', weight: 2, category: 'attitude' },
  { phrase: 'ổn áp', weight: 2, category: 'general' },
  { phrase: 'ưng ý', weight: 2, category: 'general' },
  { phrase: 'cảm ơn', weight: 2, category: 'general' },
  { phrase: 'tốt', weight: 2, category: 'general' },
  { phrase: 'giỏi', weight: 2, category: 'quality' },
  { phrase: 'nhanh', weight: 2, category: 'speed' },
  { phrase: 'sạch', weight: 2, category: 'quality' },
  { phrase: 'đẹp', weight: 2, category: 'quality' },
  { phrase: 'kỹ', weight: 2, category: 'quality' },
  { phrase: 'ok', weight: 1.5, category: 'general' },

  // Mild (+1)
  { phrase: 'tạm ổn', weight: 1, category: 'general' },
  { phrase: 'khá ổn', weight: 1, category: 'general' },
  { phrase: 'dễ thương', weight: 1, category: 'attitude' },
  { phrase: 'nhẹ nhàng', weight: 1, category: 'attitude' },
  { phrase: 'tiện lợi', weight: 1, category: 'general' },
  { phrase: 'ổn', weight: 1, category: 'general' },
  { phrase: 'được', weight: 1, category: 'general' },
  { phrase: 'gọn', weight: 1, category: 'quality' },
];

/**
 * Bộ từ vựng tiêu cực chuyên biệt cho dịch vụ tại nhà HandyGo.
 */
export const NEGATIVE_LEXICON: readonly LexiconEntry[] = [
  // Strong (-3)
  { phrase: 'lừa đảo', weight: -3, category: 'trust' },
  { phrase: 'chặt chém', weight: -3, category: 'price' },
  { phrase: 'vòi tiền', weight: -3, category: 'price' },
  { phrase: 'đòi thêm tiền', weight: -3, category: 'price' },
  { phrase: 'ăn chặn', weight: -3, category: 'trust' },
  { phrase: 'gian lận', weight: -3, category: 'trust' },
  { phrase: 'mất dạy', weight: -3, category: 'attitude' },
  { phrase: 'vô văn hóa', weight: -3, category: 'attitude' },
  { phrase: 'xúc phạm', weight: -3, category: 'attitude' },
  { phrase: 'đe dọa', weight: -3, category: 'attitude' },
  { phrase: 'bỏ ngang', weight: -3, category: 'trust' },
  { phrase: 'bỏ việc', weight: -3, category: 'trust' },
  { phrase: 'bom hàng', weight: -3, category: 'trust' },
  { phrase: 'hủy kèo', weight: -3, category: 'trust' },
  { phrase: 'phá hoại', weight: -3, category: 'quality' },
  { phrase: 'làm hỏng', weight: -3, category: 'quality' },
  { phrase: 'hư nặng hơn', weight: -3, category: 'quality' },
  { phrase: 'tệ hại', weight: -3, category: 'general' },
  { phrase: 'kinh khủng', weight: -3, category: 'general' },
  { phrase: 'thất vọng tràn trề', weight: -3, category: 'general' },
  { phrase: 'không bao giờ quay lại', weight: -3, category: 'general' },
  { phrase: 'cạch mặt', weight: -3, category: 'general' },
  { phrase: 'tẩy chay', weight: -3, category: 'general' },
  { phrase: 'báo công an', weight: -3, category: 'trust' },
  { phrase: 'lừa', weight: -3, category: 'trust' },
  { phrase: 'bịp', weight: -3, category: 'trust' },
  { phrase: 'chửi', weight: -3, category: 'attitude' },

  // Medium (-2)
  { phrase: 'cẩu thả', weight: -2, category: 'quality' },
  { phrase: 'qua loa', weight: -2, category: 'quality' },
  { phrase: 'làm cho có', weight: -2, category: 'quality' },
  { phrase: 'chưa khắc phục', weight: -2, category: 'quality' },
  { phrase: 'vẫn hỏng', weight: -2, category: 'quality' },
  { phrase: 'lại hư', weight: -2, category: 'quality' },
  { phrase: 'trễ giờ', weight: -2, category: 'speed' },
  { phrase: 'chậm trễ', weight: -2, category: 'speed' },
  { phrase: 'chậm chạp', weight: -2, category: 'speed' },
  { phrase: 'cao su', weight: -2, category: 'speed' },
  { phrase: 'cọc cằn', weight: -2, category: 'attitude' },
  { phrase: 'thô lỗ', weight: -2, category: 'attitude' },
  { phrase: 'khó chịu', weight: -2, category: 'attitude' },
  { phrase: 'cau có', weight: -2, category: 'attitude' },
  { phrase: 'thái độ', weight: -2, category: 'attitude' },
  { phrase: 'bừa bộn', weight: -2, category: 'quality' },
  { phrase: 'đắt đỏ', weight: -2, category: 'price' },
  { phrase: 'hét giá', weight: -2, category: 'price' },
  { phrase: 'báo giá sai', weight: -2, category: 'price' },
  { phrase: 'thiếu trung thực', weight: -2, category: 'trust' },
  { phrase: 'không trung thực', weight: -2, category: 'trust' },
  { phrase: 'thất vọng', weight: -2, category: 'general' },
  { phrase: 'không hài lòng', weight: -2, category: 'general' },
  { phrase: 'phí tiền', weight: -2, category: 'price' },
  { phrase: 'mất thời gian', weight: -2, category: 'speed' },
  { phrase: 'bực mình', weight: -2, category: 'general' },
  { phrase: 'kém chuyên nghiệp', weight: -2, category: 'attitude' },
  { phrase: 'thiếu dụng cụ', weight: -2, category: 'quality' },
  { phrase: 'tệ', weight: -2, category: 'general' },
  { phrase: 'kém', weight: -2, category: 'quality' },
  { phrase: 'ẩu', weight: -2, category: 'quality' },
  { phrase: 'bẩn', weight: -2, category: 'quality' },
  { phrase: 'dơ', weight: -2, category: 'quality' },
  { phrase: 'mắc', weight: -2, category: 'price' },
  { phrase: 'đắt', weight: -2, category: 'price' },
  { phrase: 'trễ', weight: -2, category: 'speed' },
  { phrase: 'chậm', weight: -2, category: 'speed' },
  { phrase: 'lười', weight: -2, category: 'attitude' },
  { phrase: 'hỏng', weight: -2, category: 'quality' },
  { phrase: 'hư', weight: -2, category: 'quality' },

  // Mild (-1)
  { phrase: 'hơi chậm', weight: -1, category: 'speed' },
  { phrase: 'hơi đắt', weight: -1, category: 'price' },
  { phrase: 'hơi ẩu', weight: -1, category: 'quality' },
  { phrase: 'hơi lâu', weight: -1, category: 'speed' },
  { phrase: 'chờ lâu', weight: -1, category: 'speed' },
  { phrase: 'chưa ưng', weight: -1, category: 'general' },
  { phrase: 'chưa kỹ', weight: -1, category: 'quality' },
  { phrase: 'lâu', weight: -1, category: 'speed' },
];

/**
 * Các mẫu câu khen quá ngắn/chung chung thường gặp ở seeding 5 sao.
 */
export const GENERIC_SEEDING_PHRASES: readonly string[] = [
  'ok',
  'tốt',
  'tốt lắm',
  'rất tốt',
  'tuyệt vời',
  '10 điểm',
  'uy tín',
  'hài lòng',
  'xuất sắc',
];

export const POSITIVE_SCORE_THRESHOLD = 0.75;
export const NEGATIVE_SCORE_THRESHOLD = -0.75;
export const SEEDING_MAX_COMMENT_LENGTH = 15;
export const NEGATION_DAMPEN_FACTOR = 0.75;
export const NEGATION_WINDOW_TOKENS = 2;

