import { Module } from '@nestjs/common';
import { AuthModule } from '@app/auth';
import { UserTrustDatabaseModule } from '@app/database';
import { ReviewsAdminController } from './reviews-admin.controller.js';
import { ReviewsAdminService } from './reviews-admin.service.js';
import { ReviewSentimentAnalyzerService } from './sentiment/review-sentiment-analyzer.service.js';

@Module({
  imports: [UserTrustDatabaseModule, AuthModule],
  controllers: [ReviewsAdminController],
  providers: [ReviewsAdminService, ReviewSentimentAnalyzerService],
  exports: [ReviewsAdminService, ReviewSentimentAnalyzerService],
})
export class ReviewsModule {}

