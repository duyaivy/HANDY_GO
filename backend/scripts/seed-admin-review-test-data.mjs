import pg from 'pg';

const APPLY_FLAG = '--apply';
const ALLOW_HOSTED_FLAG = '--allow-hosted-db';
const DATABASE_KEYS = [
  ['user-trust', 'DATABASE_URL_USER_TRUST'],
  ['catalog', 'DATABASE_URL_CATALOG'],
];

const USERS = [
  {
    id: '6f9019d0-77d4-4fd8-86c7-000000000001',
    fullName: '[TEST] Khách hàng đánh giá A',
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-000000000002',
    fullName: '[TEST] Khách hàng đánh giá B',
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-000000000003',
    fullName: '[TEST] Thợ đánh giá A',
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-000000000004',
    fullName: '[TEST] Thợ đánh giá B',
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-000000000005',
    fullName: '[TEST] Admin kiểm duyệt',
  },
];

const REVIEWS = [
  {
    id: '6f9019d0-77d4-4fd8-86c7-100000000001',
    orderId: '6f9019d0-77d4-4fd8-86c7-200000000001',
    serviceIndex: 0,
    customerIndex: 0,
    workerIndex: 2,
    rating: 5,
    comment: 'Thợ làm việc nhanh, chuyên nghiệp và rất chu đáo.',
    status: 'published',
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-100000000002',
    orderId: '6f9019d0-77d4-4fd8-86c7-200000000002',
    serviceIndex: 0,
    customerIndex: 1,
    workerIndex: 3,
    rating: 1,
    comment: 'Thợ đến trễ, làm việc cẩu thả và thái độ khó chịu.',
    status: 'hidden',
    isEdited: true,
    moderated: true,
    hasMedia: true,
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-100000000003',
    orderId: '6f9019d0-77d4-4fd8-86c7-200000000003',
    serviceIndex: 1,
    customerIndex: 0,
    workerIndex: 3,
    rating: 3,
    comment: 'Công việc hoàn thành ở mức bình thường.',
    status: 'flagged',
    moderated: true,
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-100000000004',
    orderId: '6f9019d0-77d4-4fd8-86c7-200000000004',
    serviceIndex: 1,
    customerIndex: 1,
    workerIndex: 2,
    rating: 4,
    comment: 'Thợ thân thiện, làm khá kỹ và đúng giờ.',
    status: 'published',
    hasMedia: true,
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-100000000005',
    orderId: '6f9019d0-77d4-4fd8-86c7-200000000005',
    serviceIndex: 0,
    customerIndex: 0,
    workerIndex: 3,
    rating: 2,
    comment: 'Chất lượng kém, xử lý chưa khắc phục được lỗi.',
    status: 'removed',
    isEdited: true,
    moderated: true,
  },
  {
    id: '6f9019d0-77d4-4fd8-86c7-100000000006',
    orderId: '6f9019d0-77d4-4fd8-86c7-200000000006',
    serviceIndex: 1,
    customerIndex: 1,
    workerIndex: 2,
    rating: 5,
    comment: 'Dịch vụ tốt, thợ tận tình và làm sạch sẽ.',
    status: 'published',
  },
];

function assertDatabaseTarget(name, connectionString, allowHostedDatabase) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${name} database URL không hợp lệ`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  if (!isLocal && !allowHostedDatabase) {
    throw new Error(
      `${name} database không phải local (${hostname}). Seed bị chặn để tránh ghi nhầm DB dùng chung.`,
    );
  }
}

async function seed() {
  if (!process.argv.includes(APPLY_FLAG)) {
    console.log(
      'Chưa ghi dữ liệu. Chỉ chạy seed khi truyền cờ --apply vào database local.',
    );
    console.log('Ví dụ: pnpm run seed:user-trust:admin-reviews -- --apply');
    return;
  }

  const allowHostedDatabase = process.argv.includes(ALLOW_HOSTED_FLAG);
  const connectionStrings = DATABASE_KEYS.map(([name, envKey]) => {
    const connectionString = process.env[envKey]?.trim();
    if (!connectionString) {
      throw new Error(`${envKey} là bắt buộc`);
    }
    assertDatabaseTarget(name, connectionString, allowHostedDatabase);
    return [name, connectionString];
  });

  const connectionStringByName = new Map(connectionStrings);
  const catalogPool = new pg.Pool({
    connectionString: connectionStringByName.get('catalog'),
  });
  const userTrustPool = new pg.Pool({
    connectionString: connectionStringByName.get('user-trust'),
  });

  try {
    const { rows: services } = await catalogPool.query(`
      SELECT id, name
      FROM catalog_service.services
      WHERE is_active = TRUE
      ORDER BY id
      LIMIT 2
    `);

    if (services.length < 2) {
      throw new Error(
        'Cần ít nhất hai dịch vụ active trong Catalog DB local để tạo seed.',
      );
    }

    const client = await userTrustPool.connect();
    try {
      await client.query('BEGIN');

      const { rows: existingUsers } = await client.query(
        `
        SELECT id, full_name
        FROM user_trust_service.users
        WHERE id = ANY($1::uuid[])
        `,
        [USERS.map((user) => user.id)],
      );
      if (existingUsers.some((user) => !user.full_name.startsWith('[TEST] '))) {
        throw new Error(
          'Phát hiện user ID seed trùng với user không phải test.',
        );
      }

      const { rows: existingReviews } = await client.query(
        `
        SELECT id, order_id
        FROM user_trust_service.worker_reviews
        WHERE id = ANY($1::uuid[]) OR order_id = ANY($2::uuid[])
        `,
        [
          REVIEWS.map((review) => review.id),
          REVIEWS.map((review) => review.orderId),
        ],
      );
      const reviewOrders = new Map(
        REVIEWS.map((review) => [review.id, review.orderId]),
      );
      if (
        existingReviews.some(
          (review) => reviewOrders.get(review.id) !== review.order_id,
        )
      ) {
        throw new Error(
          'Phát hiện review/order ID seed trùng với dữ liệu khác.',
        );
      }

      for (const user of USERS) {
        await client.query(
          `
          INSERT INTO user_trust_service.users
            (id, full_name, status, created_at, updated_at)
          VALUES ($1, $2, 'active', NOW(), NOW())
          ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            status = 'active',
            updated_at = NOW()
          `,
          [user.id, user.fullName],
        );
      }

      for (const review of REVIEWS) {
        const service = services[review.serviceIndex];
        const customer = USERS[review.customerIndex];
        const worker = USERS[review.workerIndex];
        const moderator = review.moderated ? USERS[4] : null;

        await client.query(
          `
          INSERT INTO user_trust_service.worker_reviews (
            id, order_id, service_id, service_name, customer_user_id,
            worker_user_id, rating, attitude_rating, quality_rating,
            speed_rating, comment, status, is_edited, edited_at,
            moderated_by_user_id, moderation_note, created_at, updated_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
            $13, CASE WHEN $13 THEN NOW() ELSE NULL END, $14, $15, NOW(), NOW()
          )
          ON CONFLICT (id) DO UPDATE SET
            order_id = EXCLUDED.order_id,
            service_id = EXCLUDED.service_id,
            service_name = EXCLUDED.service_name,
            customer_user_id = EXCLUDED.customer_user_id,
            worker_user_id = EXCLUDED.worker_user_id,
            rating = EXCLUDED.rating,
            attitude_rating = EXCLUDED.attitude_rating,
            quality_rating = EXCLUDED.quality_rating,
            speed_rating = EXCLUDED.speed_rating,
            comment = EXCLUDED.comment,
            status = EXCLUDED.status,
            is_edited = EXCLUDED.is_edited,
            edited_at = EXCLUDED.edited_at,
            moderated_by_user_id = EXCLUDED.moderated_by_user_id,
            moderation_note = EXCLUDED.moderation_note,
            updated_at = NOW()
          `,
          [
            review.id,
            review.orderId,
            service.id,
            service.name,
            customer.id,
            worker.id,
            review.rating,
            review.rating <= 2
              ? 'bad'
              : review.rating === 3
                ? 'neutral'
                : 'good',
            review.rating <= 2
              ? 'bad'
              : review.rating === 3
                ? 'neutral'
                : 'good',
            review.rating <= 2
              ? 'bad'
              : review.rating === 3
                ? 'neutral'
                : 'good',
            review.comment,
            review.status,
            review.isEdited ?? false,
            moderator?.id ?? null,
            moderator ? 'Seed review for admin moderation filter test' : null,
          ],
        );
      }

      const mediaReviews = REVIEWS.filter((review) => review.hasMedia);
      const mediaIds = mediaReviews.map(
        (_, index) => `6f9019d0-77d4-4fd8-86c7-30000000000${index + 1}`,
      );
      const { rows: existingMedia } = await client.query(
        `
        SELECT id, review_id
        FROM user_trust_service.review_media
        WHERE id = ANY($1::uuid[])
        `,
        [mediaIds],
      );
      const mediaReviewIds = new Map(
        mediaReviews.map((review, index) => [mediaIds[index], review.id]),
      );
      if (
        existingMedia.some(
          (media) => mediaReviewIds.get(media.id) !== media.review_id,
        )
      ) {
        throw new Error('Phát hiện media ID seed trùng với dữ liệu khác.');
      }

      for (let index = 0; index < mediaReviews.length; index += 1) {
        const review = mediaReviews[index];
        await client.query(
          `
          INSERT INTO user_trust_service.review_media (
            id, review_id, media_type, media_url, created_at
          )
          VALUES ($1, $2, 'image', $3, NOW())
          ON CONFLICT (id) DO UPDATE SET
            review_id = EXCLUDED.review_id,
            media_type = EXCLUDED.media_type,
            media_url = EXCLUDED.media_url
          `,
          [
            `6f9019d0-77d4-4fd8-86c7-30000000000${index + 1}`,
            review.id,
            `https://example.com/admin-review-seed-${index + 1}.jpg`,
          ],
        );
      }

      await client.query('COMMIT');
      console.log(
        `Đã seed ${REVIEWS.length} review, ${USERS.length} user test, hai dịch vụ và ${mediaReviews.length} media.`,
      );
      if (allowHostedDatabase) {
        console.warn(
          'Đã seed vào database non-local theo xác nhận tường minh.',
        );
      }
      console.log(
        `Service IDs: ${services.map((service) => service.id).join(', ')}`,
      );
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await Promise.all([catalogPool.end(), userTrustPool.end()]);
  }
}

seed().catch((error) => {
  console.error('Không thể seed dữ liệu Admin reviews:', error.message);
  process.exitCode = 1;
});
