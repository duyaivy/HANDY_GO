import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class PublicServiceWorkerCountsDto {
  @ApiProperty({
    description: 'Danh sách serviceId cần thống kê số lượng thợ (phân cách bằng dấu phẩy hoặc truyền mảng)',
    example: '00000000-0000-4000-8000-000000000001,00000000-0000-4000-8000-000000000002',
  })
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      return value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
    if (Array.isArray(value)) {
      return value.map((item) => String(item).trim()).filter(Boolean);
    }
    return value;
  })
  @IsArray({ message: 'serviceIds phải là danh sách UUID' })
  @ArrayMinSize(1, { message: 'Cần truyền ít nhất 1 serviceId' })
  @ArrayMaxSize(100, { message: 'Tối đa 100 serviceId trong một lần gọi' })
  @IsUUID('all', { each: true, message: 'Mỗi serviceId phải đúng định dạng UUID' })
  serviceIds!: string[];
}

