import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../common/dto/pagination-query.dto.js';
import {
  ServiceSuggestionGroupDto,
  SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
} from '../../common/dto/suggestion-group.dto.js';

export class ServiceCategorySummaryDto {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  id!: string;

  @ApiProperty({ example: 'Appliances' })
  name!: string;

  @ApiPropertyOptional({
    example: 'https://example.com/images/appliances.png',
    nullable: true,
  })
  imageUrl!: string | null;

  @ApiPropertyOptional({ example: true })
  isActive?: boolean;

  @ApiPropertyOptional({
    description:
      'Default suggestion groups configured on the parent category',
    type: () => [ServiceSuggestionGroupDto],
    nullable: true,
    example: SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
  })
  suggestionGroups?: ServiceSuggestionGroupDto[] | null;
}

export class ServiceResponseDto {
  @ApiProperty({ example: '987e6543-e21b-12d3-a456-426614174000' })
  id!: string;

  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  categoryId!: string;

  @ApiProperty({ example: 'Air Conditioner Repair' })
  name!: string;

  @ApiPropertyOptional({
    example: 'Inspection, cleaning, and repair of AC units',
    nullable: true,
  })
  description!: string | null;

  @ApiPropertyOptional({
    example: 'https://example.com/icons/ac-repair.svg',
    nullable: true,
  })
  iconUrl!: string | null;

  @ApiPropertyOptional({
    description:
      'Service-specific suggestion groups override (null inherits from parent category)',
    type: () => [ServiceSuggestionGroupDto],
    nullable: true,
    example: SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
  })
  suggestionGroups?: ServiceSuggestionGroupDto[] | null;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiPropertyOptional({ description: 'Mandatory minimum transaction price in VND', type: String, example: '150000', nullable: true })
  basePriceMin?: string | null;

  @ApiPropertyOptional({ description: 'Upper AI pricing reference in VND', type: String, example: '400000', nullable: true })
  basePriceMax?: string | null;

  @ApiProperty({ example: '2026-10-01T00:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-10-01T00:00:00.000Z' })
  updatedAt!: Date;

  @ApiPropertyOptional({ type: () => ServiceCategorySummaryDto })
  category?: ServiceCategorySummaryDto;
}

export class PaginatedServiceDataDto {
  @ApiProperty({ type: [ServiceResponseDto] })
  data!: ServiceResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class ServiceSuccessResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({ example: 'Thao tác dịch vụ thành công' })
  message!: string;

  @ApiProperty({ type: ServiceResponseDto })
  data!: ServiceResponseDto;
}

export class ServiceListSuccessResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({ example: 'Lấy danh sách dịch vụ thành công' })
  message!: string;

  @ApiProperty({ type: PaginatedServiceDataDto })
  data!: PaginatedServiceDataDto;
}
