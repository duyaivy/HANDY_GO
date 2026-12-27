import { ApiProperty } from '@nestjs/swagger';

export class InspectionPhotoViewDto {
  @ApiProperty()
  id: string;
  @ApiProperty()
  mediaUrl: string;
}

export class InspectionViewDto {
  @ApiProperty()
  reportId: string;
  @ApiProperty()
  submittedAt: Date;
  @ApiProperty()
  decisionDeadlineAt: Date;
  @ApiProperty()
  actualCondition: string;
  @ApiProperty({ type: [InspectionPhotoViewDto] })
  photos: InspectionPhotoViewDto[];
  @ApiProperty()
  recommendation: string;
  @ApiProperty({ type: String, nullable: true })
  extraCostId: string | null;
  @ApiProperty({ type: String, nullable: true })
  decision: string | null;
  @ApiProperty({ type: String, nullable: true })
  decisionId: string | null;
  @ApiProperty({ type: Date, nullable: true })
  decidedAt: Date | null;
  @ApiProperty({ type: Date, nullable: true })
  decisionResumedAt: Date | null;
  @ApiProperty({ type: String, nullable: true })
  financialStatus: 'pending' | 'completed' | null;
  @ApiProperty({ type: Object, nullable: true })
  breakdown: Record<string, string> | null;
}
