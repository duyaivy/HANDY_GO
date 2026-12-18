# Public service reviews

Call the API Gateway with the catalog service UUID. `GET` and `HEAD` are available to guests and use the shared public rate limit.

```http
GET /api/v1/public/services/{serviceId}/reviews?page=1&limit=10&rating=5&hasComment=true&hasMedia=false&sortBy=newest
```

| Query parameter | Accepted values | Default |
| --- | --- | --- |
| `page` | Integer, at least 1 | `1` |
| `limit` | Integer from 1 to 50 | `10` |
| `rating` | Integer from 1 to 5 | All ratings |
| `hasComment` | `true` or `false` (`1` and `0` are also accepted) | All reviews |
| `hasMedia` | `true` or `false` (`1` and `0` are also accepted) | All reviews |
| `sortBy` | `newest`, `oldest`, `highest_rating`, `lowest_rating` | `newest` |

Filters combine with AND. Rating sorts use newest first within each rating. All sorts use the review ID as the final tie-breaker.

## Success response

```json
{
  "statusCode": 200,
  "message": "Lấy danh sách đánh giá công khai theo dịch vụ thành công",
  "stats": {
    "averageRating": 4.5,
    "ratingCount": 2,
    "ratingDistribution": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 1 },
    "commentCount": 1,
    "mediaCount": 0
  },
  "data": [
    {
      "id": "aa000000-0000-4000-8000-000000000001",
      "serviceId": "aa000000-0000-4000-8000-000000000002",
      "serviceName": "Vệ sinh máy lạnh",
      "rating": 5,
      "attitudeRating": "good",
      "qualityRating": "good",
      "speedRating": "good",
      "comment": "Rất hài lòng",
      "worker": {
        "id": "aa000000-0000-4000-8000-000000000003",
        "displayName": "N*** V*** A***",
        "isVerified": true
      },
      "reviewer": { "displayName": "Khách hàng ẩn danh" },
      "media": [],
      "isEdited": false,
      "editedAt": null,
      "createdAt": "2026-12-18T08:30:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
}
```

- Use `stats` for the service’s rating summary and `pagination` for filtered results. Statistics cover all eligible reviews of workers who performed the selected service. The distribution always contains keys `1` through `5`.
- Use top-level `data` as the current page. Reset `page` to `1` when changing filters. A page past `totalPages` has an empty `data` array and retains the filtered totals. A service with no eligible reviews returns zero statistics and pagination totals.
- Use `worker.id` as the public worker profile UUID. Display the returned worker and reviewer labels. For edited reviews, `editedAt` is an ISO 8601 timestamp or `null`. Subratings use `good`, `neutral`, `bad` or `null`.
- Hide the comment when `comment` is `null`. The initial public disclosure policy allows exact matches to a fixed set of safe feedback phrases. `hasComment` and `commentCount` reflect this same policy.
- The current attachment model has no public-disclosure approval. `media` is always empty, `mediaCount` is zero, and `hasMedia=true` returns an empty list with the service’s unfiltered statistics. Hide the media filter until there are publicly approved attachments.
- Treat `400` as invalid input and `404` as an unavailable catalog service or category. Handle `429` using the gateway’s rate-limit response and treat `500` as a server error.

The response schema and query parameters are available in the User Trust Service specification on the gateway Swagger page at `/docs`. The contract is ready for frontend review.
